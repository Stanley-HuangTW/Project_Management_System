"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileSpreadsheet, Plus, Search } from "lucide-react";
import { Modal } from "@/shared/components/ui/Modal";
import { SearchableSelect } from "@/shared/components/ui/SearchableSelect";
import { actionErrorMessage } from "@/shared/lib/userError";
import { savePart, setPartActive } from "@/systems/materials/actions/parts";
import { CURRENCIES } from "@/systems/materials/lib/materials";
import type { PartRow } from "@/systems/materials/lib/materialsServer";
import { ActiveBadge, Field, inputClass } from "@/systems/materials/components/materialsUi";

const PAGE = 200;

type VendorOption = { id: string; name: string };

type FormState = {
  partNo: string;
  name: string;
  spec: string;
  category: string;
  unit: string;
  manufacturer: string;
  mpn: string;
  refPrice: string;
  currency: string;
  leadTimeDays: string;
  moq: string;
  defaultVendorId: string;
  note: string;
};

const EMPTY: FormState = { partNo: "", name: "", spec: "", category: "", unit: "pcs", manufacturer: "", mpn: "", refPrice: "", currency: "TWD", leadTimeDays: "", moq: "", defaultVendorId: "", note: "" };

function toForm(p: PartRow): FormState {
  return {
    partNo: p.partNo,
    name: p.name,
    spec: p.spec,
    category: p.category,
    unit: p.unit,
    manufacturer: p.manufacturer,
    mpn: p.mpn,
    refPrice: p.refPrice === null ? "" : String(p.refPrice),
    currency: p.currency,
    leadTimeDays: p.leadTimeDays === null ? "" : String(p.leadTimeDays),
    moq: p.moq === null ? "" : String(p.moq),
    defaultVendorId: p.defaultVendorId ?? "",
    note: p.note,
  };
}

/** 料號清單:搜尋、新增、修改、停用。清單一次載入,搜尋在瀏覽器裡做;一次顯示 200 筆,按「顯示更多」往下。 */
export function PartsTable({ parts, vendors, canEdit }: { parts: PartRow[]; vendors: VendorOption[]; canEdit: boolean }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [category, setCategory] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [editing, setEditing] = useState<{ id: string | null; form: FormState } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const categories = useMemo(() => [...new Set(parts.map((p) => p.category).filter(Boolean))].sort(), [parts]);
  const vendorOptions = useMemo(() => vendors.map((v) => ({ value: v.id, label: v.name })), [vendors]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return parts.filter((p) => {
      if (!showInactive && !p.active) return false;
      if (category && p.category !== category) return false;
      if (!q) return true;
      return [p.partNo, p.name, p.spec, p.category, p.manufacturer, p.mpn, p.defaultVendorName ?? ""].some((s) => s.toLowerCase().includes(q));
    });
  }, [parts, query, showInactive, category]);

  function open(part: PartRow | null) {
    setError(null);
    setEditing({ id: part?.id ?? null, form: part ? toForm(part) : EMPTY });
  }

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setEditing((e) => (e ? { ...e, form: { ...e.form, [key]: value } } : e));
  }

  async function save() {
    if (!editing) return;
    setSaving(true);
    setError(null);
    try {
      const f = editing.form;
      const current = editing.id ? parts.find((p) => p.id === editing.id) : null;
      await savePart(editing.id, { ...f, defaultVendorId: f.defaultVendorId || null, active: current ? current.active : true });
      setEditing(null);
      router.refresh();
    } catch (err) {
      setError(actionErrorMessage(err, "儲存失敗"));
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(part: PartRow) {
    try {
      await setPartActive(part.id, !part.active);
      router.refresh();
    } catch (err) {
      setError(actionErrorMessage(err, "操作失敗"));
    }
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute left-2 top-2 text-neutral-400" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(PAGE);
            }}
            placeholder="搜尋料號、品名、規格、廠商…"
            data-testid="parts-search"
            className={`${inputClass} w-72 pl-7`}
          />
        </div>
        <select value={category} onChange={(e) => { setCategory(e.target.value); setLimit(PAGE); }} className={`${inputClass} w-40`} aria-label="分類">
          <option value="">全部分類</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-xs text-neutral-600 dark:text-neutral-300">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> 含停用
        </label>
        <span className="text-xs text-neutral-400">共 {filtered.length} 筆</span>
        {canEdit && (
          <div className="ml-auto flex items-center gap-2">
            <Link href="/materials/parts/import" data-testid="part-import-link" className="flex items-center gap-1 rounded-md border border-neutral-300 px-3 py-1.5 text-sm text-neutral-700 hover:bg-neutral-100 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-800">
              <FileSpreadsheet size={14} /> Excel 匯入
            </Link>
            <button
              type="button"
              onClick={() => open(null)}
              data-testid="part-new"
              className="flex items-center gap-1 rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
            >
              <Plus size={14} /> 新增料號
            </button>
          </div>
        )}
      </div>
      {error && !editing && <p className="mb-2 text-sm text-red-600">{error}</p>}

      <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="border-b border-neutral-200 bg-neutral-50 text-xs text-neutral-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400">
            <tr>
              <th className="px-3 py-2 font-medium">料號</th>
              <th className="px-3 py-2 font-medium">品名</th>
              <th className="px-3 py-2 font-medium">規格</th>
              <th className="px-3 py-2 font-medium">分類</th>
              <th className="px-3 py-2 font-medium">單位</th>
              <th className="px-3 py-2 font-medium">預設廠商</th>
              <th className="px-3 py-2 text-right font-medium">參考單價</th>
              <th className="px-3 py-2 text-right font-medium">交期(天)</th>
              <th className="px-3 py-2 font-medium">狀態</th>
              {canEdit && <th className="px-3 py-2" />}
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, limit).map((p) => (
              <tr
                key={p.id}
                className={`border-b border-neutral-100 last:border-0 dark:border-neutral-800 ${canEdit ? "cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-800/60" : ""} ${p.active ? "" : "text-neutral-400"}`}
                onClick={canEdit ? () => open(p) : undefined}
                data-testid="part-row"
              >
                <td className="whitespace-nowrap px-3 py-2 font-medium">{p.partNo}</td>
                <td className="px-3 py-2">{p.name}</td>
                <td className="max-w-[240px] truncate px-3 py-2" title={p.spec}>
                  {p.spec}
                </td>
                <td className="px-3 py-2">{p.category}</td>
                <td className="px-3 py-2">{p.unit}</td>
                <td className="px-3 py-2">{p.defaultVendorName ?? ""}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right">{p.refPrice === null ? "" : `${p.refPrice.toLocaleString()} ${p.currency}`}</td>
                <td className="px-3 py-2 text-right">{p.leadTimeDays ?? ""}</td>
                <td className="px-3 py-2">
                  <ActiveBadge active={p.active} />
                </td>
                {canEdit && (
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void toggleActive(p);
                      }}
                      className="text-xs text-neutral-500 hover:text-blue-600"
                    >
                      {p.active ? "停用" : "啟用"}
                    </button>
                  </td>
                )}
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={canEdit ? 10 : 9} className="px-3 py-8 text-center text-sm text-neutral-400">
                  {parts.length === 0 ? "還沒有料號。" : "沒有符合的料號。"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {filtered.length > limit && (
        <button type="button" onClick={() => setLimit(limit + PAGE)} className="mt-3 text-sm text-blue-600 hover:underline">
          顯示更多(還有 {filtered.length - limit} 筆)
        </button>
      )}

      <Modal open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={editing?.id ? "修改料號" : "新增料號"} size="lg">
        {editing && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
            className="space-y-3"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="料號" required>
                <input value={editing.form.partNo} onChange={(e) => set("partNo", e.target.value)} className={inputClass} data-testid="part-no" autoFocus />
              </Field>
              <Field label="品名" required>
                <input value={editing.form.name} onChange={(e) => set("name", e.target.value)} className={inputClass} data-testid="part-name" />
              </Field>
              <Field label="規格" className="sm:col-span-2">
                <textarea value={editing.form.spec} onChange={(e) => set("spec", e.target.value)} rows={2} className={inputClass} />
              </Field>
              <Field label="分類">
                <input value={editing.form.category} onChange={(e) => set("category", e.target.value)} list="mat-categories" className={inputClass} />
                <datalist id="mat-categories">
                  {categories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </Field>
              <Field label="單位">
                <input value={editing.form.unit} onChange={(e) => set("unit", e.target.value)} className={inputClass} />
              </Field>
              <Field label="製造商">
                <input value={editing.form.manufacturer} onChange={(e) => set("manufacturer", e.target.value)} className={inputClass} />
              </Field>
              <Field label="製造商型號">
                <input value={editing.form.mpn} onChange={(e) => set("mpn", e.target.value)} className={inputClass} />
              </Field>
              <Field label="預設廠商">
                <SearchableSelect options={vendorOptions} value={editing.form.defaultVendorId} onChange={(v) => set("defaultVendorId", v)} emptyLabel="未指定" placeholder="未指定" />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="參考單價">
                  <input value={editing.form.refPrice} onChange={(e) => set("refPrice", e.target.value)} inputMode="decimal" className={inputClass} />
                </Field>
                <Field label="幣別">
                  <select value={editing.form.currency} onChange={(e) => set("currency", e.target.value)} className={inputClass}>
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="交期(天)">
                <input value={editing.form.leadTimeDays} onChange={(e) => set("leadTimeDays", e.target.value)} inputMode="numeric" className={inputClass} />
              </Field>
              <Field label="最小訂購量">
                <input value={editing.form.moq} onChange={(e) => set("moq", e.target.value)} inputMode="numeric" className={inputClass} />
              </Field>
              <Field label="備註" className="sm:col-span-2">
                <textarea value={editing.form.note} onChange={(e) => set("note", e.target.value)} rows={2} className={inputClass} />
              </Field>
            </div>
            {error && <p className="text-sm text-red-600" data-testid="part-error">{error}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setEditing(null)} className="rounded-md px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800">
                取消
              </button>
              <button type="submit" disabled={saving} data-testid="part-save" className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
                {saving ? "儲存中…" : "儲存"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
