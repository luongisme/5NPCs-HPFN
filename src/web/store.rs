use super::{Error, Result, id, problem_text, valid};
use hpfn_planner::{
    Key, Limits, Line, Marker, Mode, Order, Placed, Plan, PlanOption, PlanOptions, Rot,
    check_export, export, measure_length, options, parse_order,
};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::{
    fs,
    io::{self, Write},
    path::Path,
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Clone, Copy, Default, Serialize, Deserialize)]
#[serde(remote = "Limits")]
pub(super) struct Bounds {
    pub max_plies: Option<u32>,
    pub max_sets: Option<u32>,
    pub table_len: Option<f64>,
}
pub(super) fn limits(l: Limits) -> Result<Limits> {
    if l.max_plies == Some(0)
        || l.max_sets == Some(0)
        || l.table_len.is_some_and(|n| n <= 0. || !n.is_finite())
    {
        return Err(Error::bad("Các giới hạn phải lớn hơn 0."));
    }
    Ok(l)
}
#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Angle {
    size: String,
    id: String,
    angle: f64,
}
pub(super) fn rotation(n: f64) -> Result<Rot> {
    match n {
        0.0 => Ok(Rot::R0),
        180.0 => Ok(Rot::R180),
        _ => Err(Error::bad(format!(
            "Góc {n} không hợp lệ, chỉ nhận 0 hoặc 180 độ."
        ))),
    }
}
#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Settings {
    pub order_id: String,
    pub mode: Mode,
    #[serde(default, with = "Bounds")]
    pub limits: Limits,
    #[serde(default)]
    angles: Vec<Angle>,
    #[serde(default = "default_minutes")]
    pub max_minutes: u32,
}
pub(super) fn default_minutes() -> u32 {
    15
}
pub(super) fn minutes(n: u32) -> Result<u32> {
    if !(1..=60).contains(&n) {
        return Err(Error::bad("Thời gian lập kế hoạch phải từ 1 đến 60 phút."));
    }
    Ok(n)
}
impl Settings {
    pub fn apply(&self, base: &Order) -> Result<Order> {
        if !valid(&self.order_id) {
            return Err(Error::bad("Mã đơn không hợp lệ."));
        }
        limits(self.limits)?;
        minutes(self.max_minutes)?;
        if self.angles.len() > base.pieces.len() {
            return Err(Error::bad("Số góc riêng vượt quá số chi tiết trong đơn."));
        }
        if !self.angles.is_empty() && self.mode != Mode::Free {
            return Err(Error::bad("Chỉ đặt góc riêng trong chế độ tự do."));
        }
        let mut o = base.clone();
        for a in &self.angles {
            let p = o
                .pieces
                .iter_mut()
                .find(|p| o.sizes[p.size] == a.size && p.id == a.id)
                .ok_or_else(|| Error::bad(format!("Không có chi tiết {}/{}.", a.size, a.id)))?;
            p.angle = Some(rotation(a.angle)?);
        }
        Ok(o)
    }
}

// Preserve exact translations, physical keys and locks. The official export
// rounds vertices and discards locks, so it cannot serve as a checkpoint.
#[derive(Serialize, Deserialize)]
struct Position {
    set: u32,
    piece: usize,
    copy: u32,
    rot: Rot,
    tx: f64,
    ty: f64,
    locked: bool,
}
#[derive(Serialize, Deserialize)]
struct SavedMarker {
    // Plan lines include spreads. Standalone library entries omit them.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    spreads: Vec<u32>,
    ratio: Vec<u32>,
    mode: Mode,
    length: f64,
    placed: Vec<Position>,
}
impl From<&Marker> for SavedMarker {
    fn from(m: &Marker) -> Self {
        Self {
            spreads: vec![],
            ratio: m.ratio.clone(),
            mode: m.mode,
            length: m.length,
            placed: m
                .placed
                .iter()
                .map(|p| Position {
                    set: p.key.set,
                    piece: p.key.piece,
                    copy: p.key.copy,
                    rot: p.rot,
                    tx: p.tx,
                    ty: p.ty,
                    locked: p.locked,
                })
                .collect(),
        }
    }
}
impl From<SavedMarker> for Marker {
    fn from(m: SavedMarker) -> Self {
        Self {
            ratio: m.ratio,
            mode: m.mode,
            length: m.length,
            placed: m
                .placed
                .into_iter()
                .map(|p| Placed {
                    key: Key {
                        set: p.set,
                        piece: p.piece,
                        copy: p.copy,
                    },
                    rot: p.rot,
                    tx: p.tx,
                    ty: p.ty,
                    locked: p.locked,
                })
                .collect(),
        }
    }
}
fn encode<S: Serializer>(plan: &Plan, s: S) -> std::result::Result<S::Ok, S::Error> {
    s.collect_seq(plan.lines.iter().map(|l| SavedMarker {
        spreads: l.spreads.clone(),
        ..SavedMarker::from(&l.marker)
    }))
}
fn decode<'de, D: Deserializer<'de>>(d: D) -> std::result::Result<Plan, D::Error> {
    Ok(Plan {
        lines: Vec::<SavedMarker>::deserialize(d)?
            .into_iter()
            .map(|mut l| Line {
                spreads: std::mem::take(&mut l.spreads),
                marker: l.into(),
            })
            .collect(),
    })
}

pub(super) fn load_library(dir: &Path, key: &str) -> Vec<Marker> {
    let result = fs::read(dir.join(format!("{key}.library")))
        .and_then(|bytes| Ok(serde_json::from_slice::<Vec<SavedMarker>>(&bytes)?));
    match result {
        Ok(rows) => rows.into_iter().map(Into::into).collect(),
        Err(e) => {
            eprintln!("Không đọc được thư viện {key}: {e}. Dùng sơ đồ của các phương án đã lưu.");
            vec![]
        }
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Choice {
    pub key: String,
    pub same_as: Option<String>,
    pub edited: bool,
    // Derived from the export on recovery. Never trust a flag from disk.
    #[serde(skip)]
    pub valid: bool,
    #[serde(default)]
    pub reference: bool,
    #[serde(serialize_with = "encode", deserialize_with = "decode")]
    pub plan: Plan,
}
impl Choice {
    pub fn checked_export(
        &self,
        order: &Order,
        settings: &Settings,
    ) -> std::result::Result<String, String> {
        let text = export(order, &self.plan);
        check_export(order, settings.mode, &settings.limits, &text)
            .map_err(|errors| problem_text(order, &errors[0]))?;
        Ok(text)
    }

    /// B promises fewer markers than A. Limits can leave no such plan, and an
    /// edited or pinned A can change the comparison: then B is only another plan.
    pub fn name(&self, all: &[Choice]) -> &'static str {
        let fewer = || {
            self.same_as.as_deref() == Some("A")
                || all
                    .iter()
                    .find(|c| c.key == "A")
                    .is_some_and(|a| self.plan.lines.len() < a.plan.lines.len())
        };
        match self.key.as_str() {
            "A" => "Tối ưu vải",
            "B" if fewer() => "Ít sơ đồ",
            "B" => "Phương án khác",
            "C" if self.reference => "Trừ lùi",
            "C" => "Phương án khác",
            _ => unreachable!(),
        }
    }
}
#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub(super) enum Phase {
    Queued,
    Running,
    Done,
    Stopped,
    Failed,
}
impl Phase {
    pub fn active(self) -> bool {
        matches!(self, Self::Queued | Self::Running)
    }
}
#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Snapshot {
    pub raw: Arc<str>,
    pub settings: Settings,
    pub state: Phase,
    pub elapsed_s: f64,
    pub error: Option<String>,
    #[serde(skip)]
    pub warning: Option<String>,
    pub options: Vec<Choice>,
}
impl Snapshot {
    // The visible A can be pinned across publications or discarded on recovery.
    // Derive limits here so even a legacy snapshot's proposed field is irrelevant.
    pub fn proposed(&self) -> Limits {
        let limits = self.settings.limits;
        self.options
            .iter()
            .find(|c| c.key == "A")
            .map_or(limits, |a| options::proposals(&a.plan, &limits))
    }
    pub fn best(&self) -> Option<PlanOptions> {
        let mut options = self.options.iter().map(|c| PlanOption::new(c.plan.clone()));
        Some(PlanOptions {
            a: options.next()?,
            b: options.next(),
            c: options.next(),
            proposed: self.proposed(),
        })
    }
    pub fn publish(&mut self, p: &PlanOptions) {
        let mut incoming = [("A", Some(&p.a)), ("B", p.b.as_ref()), ("C", p.c.as_ref())];
        // Keep edited keys stable. If A is pinned, make a shorter result
        // accessible through a free slot unless it is already represented.
        let pinned = |key: &str| self.options.iter().find(|c| c.key == key && c.edited);
        if let Some(a) = pinned("A")
            && p.a.fabric < PlanOption::new(a.plan.clone()).fabric
            && !incoming[1..]
                .iter()
                .any(|(k, x)| pinned(k).is_none() && x.is_some_and(|x| x.fabric == p.a.fabric))
            && let Some((_, slot)) = incoming[1..].iter_mut().find(|(k, _)| pinned(k).is_none())
        {
            *slot = Some(&p.a);
        }
        self.options = incoming
            .into_iter()
            .filter_map(|(key, c)| {
                pinned(key).cloned().or_else(|| {
                    c.map(|x| Choice {
                        key: key.into(),
                        edited: false,
                        valid: true, // The planner checks every published export.
                        reference: x.reference,
                        plan: x.plan.clone(),
                        same_as: x.same_as.map(|k| format!("{k:?}")),
                    })
                })
            })
            .collect();
        if self.options.iter().any(|c| c.edited) {
            self.refresh_duplicates();
        }
    }
    pub fn refresh_duplicates(&mut self) {
        for i in 0..self.options.len() {
            let lines = &self.options[i].plan.lines;
            let same = self.options[..i].iter().find(|c| {
                if c.plan.lines.len() != lines.len() {
                    return false;
                }
                let mut unmatched: Vec<_> = c.plan.lines.iter().collect();
                lines.iter().all(|l| {
                    let Some(index) = unmatched.iter().position(|r| {
                        l.marker.placed == r.marker.placed
                            && l.marker.ratio == r.marker.ratio
                            && l.spreads == r.spreads
                    }) else {
                        return false;
                    };
                    unmatched.swap_remove(index);
                    true
                })
            });
            self.options[i].same_as = same.map(|c| c.key.clone());
        }
    }
    pub fn index(&self, key: &str) -> Result<usize> {
        let why = match key {
            "A" => "Chưa có kế hoạch đáp ứng đơn hàng.",
            "B" => "Chưa tìm được phương án B đáp ứng các giới hạn.",
            "C" => "Chưa có đủ sơ đồ cho chuỗi trừ lùi của phương án C.",
            _ => return Err(Error::bad("Phương án phải là A, B hoặc C.")),
        };
        self.options
            .iter()
            .position(|c| c.key == key)
            .ok_or_else(|| Error::missing(why))
    }
    pub fn save(&mut self, dir: &Path, key: &str, library: Option<&[Marker]>) {
        // Independent replacements let the plan survive a broken library.
        // The warning describes this write attempt and is never persisted.
        let lib_ok = library.is_none_or(|markers| {
            let rows: Vec<_> = markers.iter().map(SavedMarker::from).collect();
            replace(dir, key, "library", &rows).is_ok()
        });
        let plan_ok = replace(dir, key, "json", self).is_ok();
        self.warning = (!(lib_ok && plan_ok)).then(|| {
            "Không lưu được đầy đủ kế hoạch trên đĩa. Hãy tải kết quả trước khi tắt máy chủ.".into()
        });
    }
}
fn replace(dir: &Path, key: &str, extension: &str, value: &impl Serialize) -> Result<()> {
    if !valid(key) {
        return Err(Error::bad("Mã kế hoạch không hợp lệ."));
    }
    let tmp = dir.join(format!("{key}.{}.tmp", id()));
    let write = || -> io::Result<()> {
        let mut file = fs::File::create_new(&tmp)?;
        file.write_all(&serde_json::to_vec(value)?)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&tmp, dir.join(format!("{key}.{extension}")))
    };
    write().map_err(|e| {
        eprintln!("Không lưu được {key}.{extension}: {e}");
        let _ = fs::remove_file(tmp);
        Error::internal("Không lưu được kế hoạch. Hãy kiểm tra thư mục lưu kết quả.")
    })
}
pub(super) fn parse(raw: &str) -> Result<(Order, Vec<String>)> {
    let (o, w) = parse_order(raw).map_err(|e| Error::bad(e.to_string()))?;
    if o.sizes.is_empty() {
        return Err(Error::bad("Đơn cần ít nhất một cỡ có số lượng dương."));
    }
    Ok((o, w.iter().map(ToString::to_string).collect()))
}
fn read(path: &Path) -> Result<(Snapshot, Order, Order)> {
    let mut s: Snapshot =
        serde_json::from_slice(&fs::read(path).map_err(|e| Error::internal(e.to_string()))?)
            .map_err(|e| Error::bad(e.to_string()))?;
    let (base, _) = parse(&s.raw)?;
    let o = s.settings.apply(&base)?;
    let mut seen = std::collections::HashSet::new();
    s.options.retain_mut(|c| {
        let mut produced = vec![0u128; o.demand.len()];
        let ok = matches!(c.key.as_str(), "A" | "B" | "C")
            && !c.plan.lines.is_empty()
            && c.plan.lines.iter().all(|l| {
                if l.marker.mode != s.settings.mode
                    || l.marker.ratio.len() != o.sizes.len()
                    || l.marker
                        .placed
                        .iter()
                        .any(|p| p.key.piece >= o.pieces.len())
                    || l.spreads.is_empty()
                    || l.spreads
                        .iter()
                        .any(|&n| n == 0 || s.settings.limits.max_plies.is_some_and(|max| n > max))
                {
                    return false;
                }
                let plies: u128 = l.spreads.iter().copied().map(u128::from).sum();
                for (count, &sets) in produced.iter_mut().zip(&l.marker.ratio) {
                    *count += plies * u128::from(sets);
                }
                true
            })
            && produced
                .iter()
                .copied()
                .eq(o.demand.iter().copied().map(u128::from))
            && seen.insert(c.key.clone());
        if ok {
            // Piece indices are safe now. Rank the unrounded geometry and
            // keep a failed edit available for repair without pinning it.
            for line in &mut c.plan.lines {
                measure_length(&o, &mut line.marker);
            }
            c.valid = c.checked_export(&o, &s.settings).is_ok();
            c.edited &= c.valid;
            c.reference = c.key == "C" && options::is_chain(&o, &s.settings.limits, &c.plan);
        } else {
            eprintln!("Bỏ phương án {} bị hỏng trong {}", c.key, path.display());
        }
        ok
    });
    // Older files can carry a wrong flag even when every option is valid.
    s.refresh_duplicates();
    if s.state.active() {
        s.state = Phase::Stopped
    }
    Ok((s, base, o))
}
// Hash the parsed base order before per-run angle overrides. FNV-1a keeps
// the key stable across processes and Rust releases.
pub(super) fn order_key(o: &Order) -> String {
    let pieces: Vec<_> = o
        .pieces
        .iter()
        .map(|p| (p.size, &p.id, p.quantity, &p.vertices, p.angle))
        .collect();
    let bytes = serde_json::to_vec(&(o.width, o.table_len, &o.sizes, &o.demand, pieces)).unwrap();
    let hash = bytes.into_iter().fold(0xcbf29ce484222325u64, |h, b| {
        (h ^ u64::from(b)).wrapping_mul(0x100000001b3)
    });
    format!("{hash:016x}")
}

fn leap(year: u64) -> bool {
    year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400))
}

fn month_lengths(year: u64) -> [u64; 12] {
    [
        31,
        28 + u64::from(leap(year)),
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ]
}

fn valid_utc(s: &str) -> bool {
    let format = b"####-##-##T##:##:##.#########Z";
    if s.len() != format.len()
        || !s.bytes().zip(format).all(|(b, &f)| {
            if f == b'#' {
                b.is_ascii_digit()
            } else {
                b == f
            }
        })
    {
        return false;
    }
    // The format check guarantees fixed-width ASCII decimal fields.
    let number = |range: std::ops::Range<usize>| s[range].parse::<u64>().unwrap();
    let month = number(5..7);
    (1..=12).contains(&month)
        && (1..=month_lengths(number(0..4))[month as usize - 1]).contains(&number(8..10))
        && number(11..13) < 24
        && number(14..16) < 60
        && number(17..19) < 60
}

fn utc(t: SystemTime) -> String {
    let elapsed = t.duration_since(UNIX_EPOCH).unwrap_or_default();
    let seconds = elapsed.as_secs();
    let mut days = seconds / 86400;
    let mut year = 1970;
    loop {
        let n = 365 + u64::from(leap(year));
        if days < n {
            break;
        }
        days -= n;
        year += 1;
    }
    let mut month = 1;
    for n in month_lengths(year) {
        if days < n {
            break;
        }
        days -= n;
        month += 1;
    }
    format!(
        "{year:04}-{month:02}-{:02}T{:02}:{:02}:{:02}.{:09}Z",
        days + 1,
        seconds / 3600 % 24,
        seconds / 60 % 60,
        seconds % 60,
        elapsed.subsec_nanos()
    )
}

#[test]
fn utc_calendar() {
    use std::time::Duration;
    for (s, expected) in [
        (0, "1970-01-01T00:00:00"),
        (951782400, "2000-02-29T00:00:00"),
        (1709251199, "2024-02-29T23:59:59"),
        (4107542400, "2100-03-01T00:00:00"),
    ] {
        assert_eq!(
            utc(UNIX_EPOCH + Duration::new(s, 123_456_700)),
            format!("{expected}.123456700Z")
        );
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Metadata {
    pub name: Option<String>,
    pub pinned: bool,
    pub created: String,
    pub parent_id: Option<String>,
    pub order_name: Option<String>,
}

impl Metadata {
    pub fn new(order_name: Option<String>) -> Self {
        Self {
            name: None,
            pinned: false,
            created: utc(SystemTime::now()),
            parent_id: None,
            order_name,
        }
    }
    pub fn save(&self, dir: &Path, key: &str) -> Result<()> {
        replace(dir, key, "meta", self)
    }
    pub fn load(dir: &Path, key: &str) -> Self {
        let path = dir.join(format!("{key}.json"));
        fs::read(path.with_extension("meta"))
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Self>(&bytes).ok())
            .filter(|m| {
                valid_utc(&m.created)
                    && m.parent_id.as_deref().is_none_or(valid)
                    && m.name
                        .as_ref()
                        .is_none_or(|n| (1..=80).contains(&n.trim().chars().count()))
                    && m.order_name
                        .as_ref()
                        .is_none_or(|n| (1..=120).contains(&n.trim().chars().count()))
            })
            .unwrap_or_else(|| Self {
                created: utc(fs::metadata(path)
                    .and_then(|m| m.modified())
                    .unwrap_or(UNIX_EPOCH)),
                ..Self::new(None)
            })
    }
    pub fn display(&self, mode: Mode, limits: Limits) -> String {
        self.name.clone().unwrap_or_else(|| {
            let label = super::mode_label(mode);
            match limits.max_sets {
                Some(n) => format!("{label} · tối đa {n} bộ"),
                None => format!("{label} · tự động"),
            }
        })
    }
}

pub(super) fn load(
    dir: &Path,
    mut accept: impl FnMut(String, Snapshot, Order, Order),
) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.extension().is_none_or(|e| e != "json") {
            continue;
        }
        let key = path.file_stem().and_then(|s| s.to_str()).unwrap_or("");
        if !valid(key) {
            eprintln!("Bỏ qua tên tệp không hợp lệ: {}", path.display());
            continue;
        }
        match read(&path) {
            Ok((s, base, o)) => accept(key.into(), s, base, o),
            Err(e) => eprintln!("Bỏ qua kế hoạch {key}: {}", e.2),
        }
    }
    Ok(())
}
