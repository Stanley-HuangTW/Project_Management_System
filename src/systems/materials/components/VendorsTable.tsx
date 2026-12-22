"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search } from "lucide-react";
import { Modal } from "@/shared/components/ui/Modal";
import { actionErrorMessage } from "@/shared/lib/userError";
import { saveVendor, setVendorActive } from "@/systems/materials/actions/vendors";
import { CURRENCIES } from "@/systems/materials/lib/materials";
import type { VendorRow } from "@/systems/materials/lib/materialsServer";
import { ActiveBadge, Field, inputClass } from "@/systems/materials/components/materialsUi";

type FormState = { code: string; name: string; taxId: string; contact: string; phone: string; email: string; address: string; paymentTerms: string; currency: string; note: string };

const EMPTY: FormState = { code: "", name: "", taxId: "", contact: "", phone: "", email: "", address: "", paymentTerms: "", currency: "TWD", note: "" };

function toForm(v: VendorRow): FormState {
  return { code: v.customCode, name: v.name, taxId: v.taxId, contact: v.contact, phone: v.phone, email: v.email, address: v.address, paymentTerms: v.paymentTerms, currency: v.currency, note: v.note };
}

/** 廠商清單:搜尋、新增、修改、停用。 */
export function VendorsTable({ vendors, canEdit }: { vendors: VendorRow[]; canEdit: boolean }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<{ id: string | null; form: FormState } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return vendors.filter((v) => {
      if (!showInactive && !v.active) return false;
      if (!q) return true;
      return [v.code, v.name, v.taxId, v.contact, v.phone, v.email].some((s) => s.toLowerCase().includes(q));
    });
  }, [vendors, query, showInactive]);

  function open(v: VendorRow | null) {
    setError(null);
    setEditing({ id: v?.id ?? null, form: v ? toForm(v) : EMPTY });
  }

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setEditing((e) => (e ? { ...e, form: { ...e.form, [key]: value } } : e));
  }

  async function save() {
    if (!editing) return;
    setSaving(true);
    setError(null);
    try {
      const current = editing.id ? vendors.find((v) => v.id === editing.id) : null;
      await saveVendor(editing.id, { ...editing.form, active: current ? current.active : true });
      setEditing(null);
      router.refresh();
    } catch (err) {
      setError(actionErrorMessage(err, "儲存失敗"));
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(v: VendorRow) {
    try {
      await setVendorActive(v.id, !v.active);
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
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜尋代號、名稱、統編、聯絡人…" data-testid="vendors-search" className={`${inputClass} w-72 pl-7`} />
        </div>
        <label className="flex items-center gap-1 text-xs text-neutral-600 dark:text-neutral-300">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> 含停用
        </label>
        <span className="text-xs text-neutral-400">共 {filtered.length} 家</span>
        {canEdit && (
          <button type="button" onClick={() => open(null)} data-testid="vendor-new" className="ml-auto flex items-center gap-1 rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700">
            <Plus size={14} /> 新增廠商
          </button>
        )}
      </div>
      {error && !editing && <p className="mb-2 text-sm text-red-600">{error}</p>}

      <div className="overflow-x-auto rounded-lg border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
        <table className="w-full min-w-[800px] text-left text-sm">
          <thead className="border-b border-neutral-200 bg-neutral-50 text-xs text-neutral-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400">
            <tr>
              <th className="px-3 py-2 font-medium">代號</th>
              <th className="px-3 py-2 font-medium">名稱</th>
              <th className="px-3 py-2 font-medium">統編</th>
              <th className="px-3 py-2 font-medium">聯絡人</th>
              <th className="px-3 py-2 font-medium">電話</th>
              <th className="px-3 py-2 font-medium">Email</th>
              <th className="px-3 py-2 font-medium">付款條件</th>
              <th className="px-3 py-2 text-right font-medium">料號數</th>
              <th className="px-3 py-2 font-medium">狀態</th>
              {canEdit && <th className="px-3 py-2" />}
            </tr>
          </thead>
          <tbody>
            {filtered.map((v) => (
              <tr
                key={v.id}
                className={`border-b border-neutral-100 last:border-0 dark:border-neutral-800 ${canEdit ? "cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-800/60" : ""} ${v.active ? "" : "text-neutral-400"}`}
                onClick={canEdit ? () => open(v) : undefined}
                data-testid="vendor-row"
              >
                <td className="whitespace-nowrap px-3 py-2">{v.code}</td>
                <td className="px-3 py-2 font-medium">{v.name}</td>
                <td className="px-3 py-2">{v.taxId}</td>
                <td className="px-3 py-2">{v.contact}</td>
                <td className="whitespace-nowrap px-3 py-2">{v.phone}</td>
                <td className="px-3 py-2">{v.email}</td>
                <td className="px-3 py-2">{v.paymentTerms}</td>
                <td className="px-3 py-2 text-right">{v.partCount}</td>
                <td className="px-3 py-2">
                  <ActiveBadge active={v.active} />
                </td>
                {canEdit && (
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void toggleActive(v);
                      }}
                      className="text-xs text-neutral-500 hover:text-blue-600"
                    >
                      {v.active ? "停用" : "啟用"}
                    </button>
                  </td>
                )}
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={canEdit ? 10 : 9} className="px-3 py-8 text-center text-sm text-neutral-400">
                  {vendors.length === 0 ? "還沒有廠商。" : "沒有符合的廠商。"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Modal open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={editing?.id ? "修改廠商" : "新增廠商"} size="lg">
        {editing && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
            className="space-y-3"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="廠商名稱" required className="sm:col-span-2">
                <input value={editing.form.name} onChange={(e) => set("name", e.target.value)} className={inputClass} data-testid="vendor-name" autoFocus />
              </Field>
              <Field label="廠商代號(可不填,系統會排 V0001)">
                <input value={editing.form.code} onChange={(e) => set("code", e.target.value)} className={inputClass} />
              </Field>
              <Field label="統一編號">
                <input value={editing.form.taxId} onChange={(e) => set("taxId", e.target.value)} className={inputClass} />
              </Field>
              <Field label="聯絡人">
                <input value={editing.form.contact} onChange={(e) => set("contact", e.target.value)} className={inputClass} />
              </Field>
              <Field label="電話">
                <input value={editing.form.phone} onChange={(e) => set("phone", e.target.value)} className={inputClass} />
              </Field>
              <Field label="Email">
                <input value={editing.form.email} onChange={(e) => set("email", e.target.value)} className={inputClass} />
              </Field>
              <Field label="付款條件">
                <input value={editing.form.paymentTerms} onChange={(e) => set("paymentTerms", e.target.value)} className={inputClass} />
              </Field>
              <Field label="地址" className="sm:col-span-2">
                <input value={editing.form.address} onChange={(e) => set("address", e.target.value)} className={inputClass} />
              </Field>
              <Field label="慣用幣別">
                <select value={editing.form.currency} onChange={(e) => set("currency", e.target.value)} className={inputClass}>
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="備註" className="sm:col-span-2">
                <textarea value={editing.form.note} onChange={(e) => set("note", e.target.value)} rows={2} className={inputClass} />
              </Field>
            </div>
            {error && <p className="text-sm text-red-600" data-testid="vendor-error">{error}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setEditing(null)} className="rounded-md px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800">
                取消
              </button>
              <button type="submit" disabled={saving} data-testid="vendor-save" className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
                {saving ? "儲存中…" : "儲存"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
