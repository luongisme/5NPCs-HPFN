import { useCallback, useEffect, useState, useLayoutEffect, useRef, type ComponentProps, type ComponentType } from "react";
import { History as Clock, Moon, Sun } from "lucide-react";
import { Nest } from "./features/nest/Nest.tsx";
import { MarkerPage, ToolbarSlot } from "./features/marker/MarkerPage.tsx";
import { OrderPicker } from "./features/marker/OrderPicker"
import { OrderHistory } from "./features/marker/OrderHistory.tsx";
import { getState, undoToast, useEditor } from "./features/marker/store";
import { useChosenPlan, useShownPlan } from "./features/marker/chosen"
import { currentStep, listHash, markerHash, orderId, progressId, readPlace, savedMarker, stepId, useHash } from "./features/marker/place";
import { useLogWarning } from "./features/marker/runLog";
import { History } from "./features/history/History.tsx";
import { Measured } from "./features/measured/Measured.tsx";
import { Cost } from "./features/cost/Cost.tsx";
import NpcBot from "./features/npcbot/NpcBot.tsx";
import { Mascot } from "./features/npcbot/Mascot.tsx";
import { nextChatChoice, type ChatChoice, type Tab } from "./features/npcbot/api.ts"

// The history, measured and cost pages open by address only, such as #lich-su.
type Page = "xep" | "giac" | "lich-su" | "ket-qua" | "don-hang" | "npc-bot";

function parseHash(): { page: Page; planId: string | null } {
  const raw = location.hash.slice(1);
  if (raw.startsWith("xep-") && raw.length > 4) {
    try {
      return { page: "xep", planId: decodeURIComponent(raw.slice(4)) };
    } catch {
      return { page: "xep", planId: raw.slice(4) };
    }
  }
  if (raw === "lich-su" || raw === "ket-qua" || raw === "don-hang" || raw === "npc-bot" || raw === "xep") {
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

const BotFace = () => <Mascot size={26} />;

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
  const [orders, setOrders] = useState(false);
  const [chatChoice, setChatChoice] = useState<ChatChoice>()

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
  // The bot names a place; a finished run opens that run.
  const goTo = useCallback((tab: Tab, id?: string) => {
    const { code, id: open } = getState();
    location.hash = tab === "list" ? listHash : markerHash(id ? id + "-1" : open || orderId(code), { step: tab });
  }, []);
  const measuring = useEditor(s => s.tool === "ruler") && route.page === "giac"
  const chatting = route.page === "npc-bot";

  return (
    <>
      <ToastHost />
      <header inert={measuring} ref={bar} className="masthead sticky top-0 z-20">
        <div className="top-row">
          <Logo />
          <OrderPicker />
          <Steps />
          <div className="utilities">
          <BarLink href="#npc-bot" name="NPC-Bot" Icon={BotFace} current={chatting} />
          <BarButton label="Lịch sử đơn hàng" aria-expanded={orders} onClick={() => setOrders((open) => !open)}>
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
        <div className="workspace-slot" ref={setSlot} />
      </header>
      <div className="flex min-w-0 items-start">
        <div className="min-w-0 flex-1" hidden={chatting}>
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
        {/* Kept in the tree so that the conversation is not lost on another page. */}
        <main className="wrap min-w-0 flex-auto" hidden={!chatting}>
          <h1 className="sr-only">NPC-Bot</h1>
          <div><NpcBot active={chatting} goTo={goTo} choice={chatChoice} /></div>
        </main>
        {orders && <OrderHistory onClose={() => setOrders(false)}
          onChat={chatting ? target => setChatChoice(previous => nextChatChoice(previous, target)) : undefined} />}
      </div>
    </>
  );
}

const steps = [["order", "Đơn hàng"], ["marker", "Giác sơ đồ"], ["compare", "So sánh & duyệt"],
  ["cost", "Chi phí & lợi nhuận"], ["report", "Bàn giao"]] as const

export function Steps() {
  const hash = useHash(), current = currentStep(hash), { whole, list, id: requested } = readPlace(hash)
  const id = useEditor(s => s.id || orderId(s.code))
  const code = useEditor(s => s.code), picked = useChosenPlan(code)
  const work = useEditor(s => s.work[code]), open = work.planId
  const progress = progressId(work)
  const shown = useShownPlan(code)
  const result = stepId(code, shown ?? picked?.planId ?? open)
  const saved = savedMarker(requested)
  function destination(step: typeof steps[number][0]) {
    if (saved && saved[1] !== open) return saved[0]
    if (requested?.startsWith("order-") && requested !== orderId(code)) return requested
    if (progress && (step === "order" || step === "marker")) return progress
    if (shown && savedMarker(result)) return result
    if (step === "order") return id
    if (step === "marker") return picked ? picked.planId + "-1" : id
    return result
  }
  const nav = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const row = nav.current!, link = row.querySelector<HTMLElement>("[aria-current]")
    if (!link) return
    const reveal = () => {
      if (row.scrollWidth > row.clientWidth) link.scrollIntoView({ inline: "nearest", block: "nearest" })
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(row)
    return () => observer.disconnect()
  }, [current])
  return <>
    <a className="list-link" href={listHash} aria-current={list ? "page" : undefined}>Danh sách</a>
    <nav ref={nav} aria-label="Các bước" className="steps">
      {steps.map(([step, label], i) => <a key={step} href={markerHash(destination(step), { whole, step })}
        aria-current={current === step ? "step" : undefined}><span>{i + 1}</span> {label}</a>)}
    </nav>
  </>
}

function BarLink({ href, name, Icon, current }: { href: string; name: string; Icon: ComponentType<{ className?: string; "aria-hidden"?: "true" }>; current: boolean }) {
  return (
    <a href={href} aria-label={name} title={name} aria-current={current ? "page" : undefined} className="utility bar-link">
      <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
      <span>{name}</span>
    </a>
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

export function Logo() {
  return <a href="/gioi-thieu/" aria-label="Về trang giới thiệu" className="logo">
    <img src="/icons/favicon.svg" alt="" width={28} height={28} className="shrink-0" />
    <span>HPFN</span>
  </a>
}

function ToastHost() {
  const toast = useEditor(s => s.toast), warning = useLogWarning(), measuring = useEditor(s => s.tool === "ruler")
  return <>
    {warning && <p role="alert" className="bg-panel px-4 py-2 text-warn">Không lưu được các lần chạy trong trình duyệt. Tải lại trang sẽ mất các bản chưa ghi.</p>}
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4 text-[13px]">
      {toast && <span className="flex max-w-140 items-center gap-4 rounded bg-ink px-4 py-3 text-surface shadow-lg">{toast.text}
        {toast.undo && !measuring && <button type="button" onClick={undoToast} className="pointer-events-auto cursor-pointer font-semibold whitespace-nowrap underline">{toast.action}</button>}
      </span>}
    </div>
  </>
}
