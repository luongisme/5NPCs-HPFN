import { useEffect, useState, useLayoutEffect, useRef, type ComponentProps } from "react";
import { History as Clock, MessageCircle, Moon, Sun } from "lucide-react";
import { Nest } from "./features/nest/Nest.tsx";
import { MarkerPage, ToolbarSlot } from "./features/marker/MarkerPage.tsx";
import { ChatPanel } from "./features/marker/ChatPanel.tsx";
import { OrderHistory } from "./features/marker/OrderHistory.tsx";
import { listHash } from "./features/marker/place.ts";
import { History } from "./features/history/History.tsx";
import { Measured } from "./features/measured/Measured.tsx";
import { Cost } from "./features/cost/Cost.tsx";

// Only the marker page is on the top bar. The others still open by address, such as #xep.
type Page = "xep" | "giac" | "lich-su" | "ket-qua" | "don-hang";
type Panel = "chat" | "orders";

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
  return { page: "giac", planId: null };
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
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const bar = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      document.documentElement.style.setProperty("--bar-height", entry.borderBoxSize[0].blockSize + "px");
    });
    observer.observe(bar.current!);
    return () => observer.disconnect();
  }, []);
  const [panel, setPanel] = useState<Panel | null>(null);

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
  const toggle = (next: Panel) => setPanel((open) => (open === next ? null : next));
  const closePanel = () => setPanel(null);

  return (
    <>
      <header ref={bar} className="masthead sticky top-0 z-20">
        <div className="top-row">
          <a
            href={listHash}
            aria-label="HPFN, về danh sách sơ đồ"
            className="logo"
          >
            <img src="/icons/favicon.svg" alt="" width={28} height={28} className="shrink-0" />
            <span>HPFN</span>
          </a>
          <div className="workspace-slot" ref={setSlot} />
          <div className="utilities">
          <BarButton label="Trợ lý" aria-expanded={panel === "chat"} onClick={() => toggle("chat")}>
            <MessageCircle className="w-[18px] h-[18px]" aria-hidden="true" />
          </BarButton>
          <BarButton label="Lịch sử đơn hàng" aria-expanded={panel === "orders"} onClick={() => toggle("orders")}>
            <Clock className="w-[18px] h-[18px]" aria-hidden="true" />
          </BarButton>
          <BarButton label={dark ? "Giao diện sáng" : "Giao diện tối"} onClick={() => setDark((d) => !d)}>
            {dark ? (
              <Sun className="w-[18px] h-[18px]" aria-hidden="true" />
            ) : (
              <Moon className="w-[18px] h-[18px]" aria-hidden="true" />
            )}
          </BarButton>
          </div>
        </div>
      </header>
      <div className="flex items-start">
        <div className="flex-1">
          {route.page === "giac" && <ToolbarSlot value={slot}><MarkerPage /></ToolbarSlot>}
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
        </div>
        {panel === "chat" && <ChatPanel onClose={closePanel} />}
        {panel === "orders" && <OrderHistory onClose={closePanel} />}
      </div>
    </>
  );
}

function BarButton({ label, ...props }: { label: string } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="utility"
      {...props}
    />
  );
}
