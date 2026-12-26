/** Khung tạm cho màn hình chưa thiết kế. Xóa khi màn hình đã có nội dung thật. */
export default function Placeholder({ items }: { items: string[] }) {
  return <section className="rounded-lg border border-(--border) bg-(--surface)">
    <h2>Chưa thiết kế</h2>
    <p>Màn hình này cần có:</p>
    <ul className="mt-2 list-disc pl-5">{items.map(item => <li key={item}>{item}</li>)}</ul>
  </section>
}
