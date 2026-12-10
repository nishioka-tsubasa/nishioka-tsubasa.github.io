const yen = (value) => `¥${value.toLocaleString("ja-JP")}`;
const dateText = new Intl.DateTimeFormat("ja-JP", { dateStyle: "long", timeZone: "Asia/Tokyo" });

export function taxTotals(amount, { ratePercent, included, rounding }) {
  const rawTax = amount * ratePercent / (included ? 100 + ratePercent : 100);
  const tax = rounding === "floor" ? Math.floor(rawTax) : Math.round(rawTax);
  return { subtotal: included ? amount - tax : amount, tax, total: included ? amount : amount + tax };
}

function fieldList(fields, className) {
  const list = document.createElement("dl");
  list.className = className;
  for (const [label, value] of fields) {
    const field = document.createElement("div");
    const term = document.createElement("dt");
    const definition = document.createElement("dd");
    term.textContent = label;
    definition.textContent = value;
    field.append(term, definition);
    list.append(field);
  }
  return list;
}

export function renderQuoteDraft(container, record, product, rows) {
  const estimate = record.quote?.estimate;
  // Earlier local receipts stored a total, but no tax policy or quote metadata.
  const settings = estimate?.settings || product.estimate;
  const pricing = record.quote?.details;
  const quantity = pricing?.quantity ?? 1;
  const unit = pricing?.unit ?? record.total / quantity;
  const included = estimate?.included ?? product.priceTaxIncluded;
  const tax = estimate?.tax || taxTotals(unit * quantity, { ...settings, included });
  const issued = new Date(record.createdAt);
  const validUntil = new Date(issued.getTime() + settings.validDays * 86400000);

  const heading = document.createElement("h3");
  heading.textContent = "見積書の下書き";
  const metadata = fieldList([
    ["宛名", settings.addressee],
    ["見積番号", `Q-${record.number}`],
    ["発行日（案）", dateText.format(issued)],
    ["有効期限（案）", dateText.format(validUntil)],
    ["発行者（案）", settings.issuer]
  ], "draft-meta");
  const table = document.createElement("table");
  table.className = "draft-items";
  const headings = table.createTHead().insertRow();
  for (const label of ["品名・仕様", "数量", included ? "単価（税込）" : "単価（税抜）"]) {
    const header = document.createElement("th");
    header.scope = "col";
    header.textContent = label;
    headings.append(header);
  }
  const item = table.createTBody().insertRow();
  const title = document.createElement("strong");
  title.textContent = record.productName;
  const quantityLabels = product.optionGroups.filter((group) => group.type === "quantity").map((group) => group.label);
  const specs = rows.filter((row) => row.type ? row.type !== "quantity" : !quantityLabels.includes(row.label));
  item.insertCell().append(title, fieldList(specs.map(({ label, value }) => [label, value ?? "—"]), "draft-specs"));
  item.insertCell().textContent = String(quantity);
  item.insertCell().textContent = yen(unit);
  const totals = fieldList([
    ["小計（税抜）", yen(tax.subtotal)],
    [`消費税（${settings.ratePercent}%）`, yen(tax.tax)],
    ["合計（税込）", yen(tax.total)]
  ], "draft-totals");
  const terms = fieldList([
    ["納期の目安", estimate?.delivery || product.deliveryEstimate],
    ["条件", estimate?.conditions || settings.conditions]
  ], "draft-meta");
  container.replaceChildren(heading, metadata, table, totals, terms);
}
