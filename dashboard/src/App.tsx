import { useEffect, useState } from "react"
import { Bot, Layers, LayoutGrid, Moon, ReceiptText, Sun } from "lucide-react"
import Order from "./features/order/Order"
import Plans from "./features/plans/Plans"
import Marker from "./features/marker/Marker"
import NpcBot from "./features/npcbot/NpcBot"

const tabs = [
  { name: "Đơn hàng", short: "Đơn hàng", Icon: ReceiptText, Screen: Order },
  { name: "Phương án cắt", short: "Phương án", Icon: Layers, Screen: Plans },
  { name: "Sơ đồ giác", short: "Sơ đồ", Icon: LayoutGrid, Screen: Marker },
  { name: "NPC-Bot", short: "NPC-Bot", Icon: Bot, Screen: null },
]

export default function App() {
  const [tab, setTab] = useState(0)
  const [dark, setDark] = useState(() => localStorage.getItem("hpfn-theme") === "dark")

  useEffect(() => {
    const theme = dark ? "dark" : "light"
    document.documentElement.dataset.theme = theme
    localStorage.setItem("hpfn-theme", theme)
  }, [dark])

  return <>
    <header>
      <div className="wrap topbar">
        <strong className="brand inline-flex items-center gap-2">
          <img src="/icons/favicon.svg" alt="" width={28} height={28} className="shrink-0" />HPFN
        </strong>
        <nav aria-label="Chức năng">
          {tabs.map(({ name, short, Icon }, i) => <button key={name} aria-label={name}
            aria-current={tab === i ? "page" : undefined} onClick={() => setTab(i)}>
            <Icon aria-hidden="true" />
            <span className="tab-short">{short}</span>
            <span className="tab-full">{name}</span>
          </button>)}
        </nav>
        <div className="actions">
          <button className="icon" aria-label={dark ? "Giao diện sáng" : "Giao diện tối"}
            onClick={() => setDark(!dark)}>{dark ? <Sun /> : <Moon />}</button>
        </div>
      </div>
    </header>
    <main className="wrap">
      <h1 className={tabs[tab].Screen ? undefined : "sr-only"}>{tabs[tab].name}</h1>
      {/* Giữ mọi màn hình trong cây để không mất dữ liệu đang nhập khi đổi tab. */}
      {tabs.map(({ name, Screen }, i) => <div key={name} hidden={tab !== i}>
        {Screen ? <Screen /> : <NpcBot active={tab === i} goTo={target => setTab({ order: 0, plans: 1, marker: 2 }[target])} />}
      </div>)}
    </main>
  </>
}
