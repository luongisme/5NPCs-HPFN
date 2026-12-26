import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { Nest } from "./features/nest/Nest.tsx";
import { MarkerPage } from "./features/marker/MarkerPage.tsx";
import { History } from "./features/history/History.tsx";
import { Measured } from "./features/measured/Measured.tsx";
import { Cost } from "./features/cost/Cost.tsx";

type Page = "xep" | "giac" | "lich-su" | "ket-qua" | "don-hang";

const PAGES: { key: Page; label: string }[] = [
  { key: "xep", label: "Xếp sơ đồ" },
  { key: "giac", label: "Giác sơ đồ" },
  { key: "lich-su", label: "Lịch sử" },
  { key: "ket-qua", label: "Kết quả đo" },
  { key: "don-hang", label: "Đơn hàng & tiền vải" },
];

function parseHash(): { page: Page; planId: string | null } {
  const raw = location.hash.slice(1);
  if (raw.startsWith("xep-") && raw.length > 4) {
    try {
      return { page: "xep", planId: decodeURIComponent(raw.slice(4)) };
    } catch {
      return { page: "xep", planId: raw.slice(4) };
    }
  }
  if (raw === "lich-su" || raw === "ket-qua" || raw === "don-hang" || raw === "xep") {
    return { page: raw, planId: null };
  }
  // The marker page reads the rest of its own hash, such as #giac/danh-sach.
  if (raw.split("/")[0] === "giac") return { page: "giac", planId: null };
  return { page: "xep", planId: null };
}

function readTheme(): boolean {
  try {
    return localStorage.getItem("hpfn-theme") === "dark";
  } catch {
    return false;
  }
}

export default function App() {
  const [route, setRoute] = useState(parseHash);
  const [openId, setOpenId] = useState(route.planId);
  const [dark, setDark] = useState<boolean>(() => readTheme());

  useEffect(() => {
    const theme = dark ? "dark" : "light";
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("hpfn-theme", theme);
    } catch {
      // Ignore storage failures.
    }
  }, [dark]);

  useEffect(() => {
    const onHashChange = () => {
      const next = parseHash();
      setRoute(next);
      // Other pages keep the open run, so it goes on while they are shown.
      if (next.page === "xep") setOpenId(next.planId);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const openRun = (id: string) => {
    location.hash = `xep-${encodeURIComponent(id)}`;
  };
  const goTo = (page: Page) => {
    if (page === "xep" && openId) openRun(openId);
    else location.hash = page;
  };

  return (
    <>
      <header className="sticky top-0 z-20 bg-(--surface) border-b border-(--border)">
        <div className="wrap flex items-center gap-2 min-h-[68px] max-[940px]:flex-wrap max-[940px]:pt-2.5">
          <span className="flex gap-[9px] items-center text-[21px] font-semibold tracking-[0.04em] mr-auto">
            <img src="/icons/favicon.svg" alt="" width={28} height={28} className="shrink-0" />
            HPFN
          </span>
          <nav
            aria-label="Trang"
            className="flex self-stretch overflow-x-auto max-[940px]:order-3 max-[940px]:w-full max-[940px]:min-h-[46px]"
          >
            {PAGES.map(({ key, label }) => {
              const current = route.page === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-current={current ? "page" : undefined}
                  onClick={() => goTo(key)}
                  className={`inline-flex items-center justify-center border-0 border-b-[3px] rounded-none bg-transparent px-3.5 max-[600px]:px-2.5 pt-[3px] text-[14px] font-semibold whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-offset-[-3px] ${
                    current
                      ? "text-(--primary) border-b-current"
                      : "text-(--fg-muted) border-b-transparent hover:bg-(--surface-muted)"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>
          <button
            type="button"
            aria-label={dark ? "Giao diện sáng" : "Giao diện tối"}
            onClick={() => setDark((d) => !d)}
            className="inline-flex items-center justify-center w-[42px] h-[42px] max-[600px]:w-[44px] max-[600px]:h-[44px] p-0 rounded-md border border-(--border-strong) bg-(--surface) text-(--fg) cursor-pointer hover:bg-(--surface-muted) shrink-0"
          >
            {dark ? (
              <Sun className="w-[18px] h-[18px]" aria-hidden="true" />
            ) : (
              <Moon className="w-[18px] h-[18px]" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>
      {route.page === "giac" && <MarkerPage />}
      <main className="wrap py-6 pb-14" hidden={route.page === "giac"}>
        <div hidden={route.page !== "xep"}>
          <Nest
            openId={openId}
            onOpen={openRun}
            onEditInput={() => {
              location.hash = "xep";
            }}
          />
        </div>
        {route.page === "lich-su" && <History onOpen={openRun} />}
        {route.page === "ket-qua" && <Measured onOpen={openRun} />}
        {route.page === "don-hang" && <Cost />}
      </main>
    </>
  );
}
