/** Khung tạm cho màn hình chưa thiết kế. Xóa khi màn hình đã có nội dung thật. */
export default function Placeholder({ title, items }: { title: string; items: string[] }) {
  return <main className="p-6">
    <section className="rounded border border-line bg-white p-5">
      <h1 className="text-lg">{title}</h1>
      <p className="mt-2 text-muted">Màn hình này chưa dựng. Sẽ có:</p>
      <ul className="mt-2 list-disc pl-5">{items.map(item => <li key={item}>{item}</li>)}</ul>
    </section>
  </main>
}
