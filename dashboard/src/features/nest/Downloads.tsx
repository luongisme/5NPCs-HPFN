import { useState } from "react";
import { Download } from "lucide-react";
import {
  exportUrl,
  reportUrl,
  type Marker,
  type OptionDetail,
  type ServerPiece,
} from "../../lib/api.ts";
import { toContest, toDxf, toPlt } from "../../lib/exportFile.ts";
import { save } from "../../lib/save.ts";
import {
  btnPrimaryCls,
  Panel,
  PanelHeader,
  SegmentedControl,
} from "../../components/Controls.tsx";

type Format = "DXF" | "PLT" | "PDF" | "JSON";

const FORMAT_OPTIONS: { value: Format; label: string }[] = [
  { value: "DXF", label: "DXF" },
  { value: "PLT", label: "PLT" },
  { value: "PDF", label: "PDF" },
  { value: "JSON", label: "JSON" },
];

function safeBaseName(fileName: string): string {
  const withoutExt = fileName.replace(/\.json$/i, "").trim();
  const cleaned = withoutExt.replace(/[<>:"/\\|?*]+/g, "_");
  return cleaned || "hpfn";
}

export function Downloads({
  planId,
  fileName,
  detail,
  marker,
  pieces,
}: {
  /** Absent for a single marker: no server report, and the JSON is built here. */
  planId?: string;
  fileName: string;
  detail: OptionDetail;
  marker: Marker | null;
  pieces: ServerPiece[];
}) {
  const [fmt, setFmt] = useState<Format>("DXF");
  const [status, setStatus] = useState<string>("");
  const [isError, setIsError] = useState(false);

  const handleDownload = () => {
    const base = safeBaseName(fileName);
    setStatus("");
    setIsError(false);

    try {
      if (fmt === "PDF" && planId) {
        window.open(reportUrl(planId, detail.key), "_blank", "noopener,noreferrer");
        setStatus("Đã mở báo cáo PDF ở tab mới.");
        return;
      }
      if (fmt === "JSON") {
        const name = `${base}-${detail.key}.json`;
        if (planId) {
          const a = document.createElement("a");
          a.href = exportUrl(planId, detail.key);
          a.download = name;
          a.click();
        } else save(toContest(detail, pieces), "application/json", name);
        setStatus(`Đang tải ${name}.`);
        return;
      }
      if (fmt === "DXF") {
        const dxf = toDxf(detail, pieces);
        const name = `${base}-${detail.key}.dxf`;
        save(dxf, "application/dxf", name);
        setStatus(`Đã tạo ${name}.`);
        return;
      }
      if (!marker) {
        setIsError(true);
        setStatus("Chưa có sơ đồ để xuất PLT.");
        return;
      }
      const plt = toPlt(marker, pieces);
      const name = `${base}-${detail.key}-sd${marker.marker_id}.plt`;
      save(plt, "text/plain;charset=utf-8", name);
      setStatus(`Đã tạo ${name}.`);
    } catch (err) {
      setIsError(true);
      setStatus(err instanceof Error ? err.message : "Không xuất được tệp.");
    }
  };

  const buttonLabel = fmt === "PDF" ? "Báo cáo PDF" : `Tải ${fmt}`;

  return (
    <Panel>
      <PanelHeader title="Tải về" />
      <div className="p-4 grid gap-2">
        <SegmentedControl
          ariaLabel="Định dạng tải về"
          value={fmt}
          options={planId ? FORMAT_OPTIONS : FORMAT_OPTIONS.filter((o) => o.value !== "PDF")}
          onChange={(v) => {
            setFmt(v);
            setStatus("");
            setIsError(false);
          }}
        />
        <button type="button" className={`${btnPrimaryCls} w-full`} onClick={handleDownload}>
          <Download className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          {buttonLabel}
        </button>
        {status && (
          <span
            role={isError ? "alert" : "status"}
            className={`text-[13px] ${isError ? "text-(--danger)" : "text-(--fg-muted)"}`}
          >
            {status}
          </span>
        )}
      </div>
    </Panel>
  );
}
