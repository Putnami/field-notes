import { notFound } from "next/navigation";
import RowsTable, { type Row } from "./rows-table";

async function loadRows(rows: number): Promise<Row[]> {
  const items: Row[] = [];
  for (let i = 1; i <= rows; i++) items.push({ id: i, name: `Item ${i}`, price: (i * 1.5).toFixed(2) });
  return items;
}

export default async function TablePage({ params }: { params: Promise<{ rows: string }> }) {
  const rows = Number((await params).rows);
  if (!Number.isInteger(rows) || rows < 1 || rows > 5000) notFound();
  const items = await loadRows(rows);
  return <RowsTable rows={rows} items={items} />;
}
