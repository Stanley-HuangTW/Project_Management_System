"use client";

import { pickable } from "@/shared/lib/suspension";
import { useMemo } from "react";
import { Avatar } from "../../shared/components/ui/Avatar";
import { SearchableSelect, type SelectOption } from "../../shared/components/ui/SearchableSelect";

/** 選一個人:帶頭像、可以打字搜尋姓名的下拉選單,用法跟原生 <select> 一樣("" = 沒選)。 */
export function UserSelect({
  users,
  extraOptions,
  value,
  onChange,
  placeholder,
  emptyLabel,
  disabled,
  className,
  title,
  ...rest
}: {
  users: { id: string; name: string; avatarUrl?: string | null }[];
  /** 排在人員前面的特殊選項(例如「— 清除 —」)。 */
  extraOptions?: SelectOption[];
  value: string;
  onChange: (userId: string) => void;
  placeholder?: string;
  emptyLabel?: string;
  disabled?: boolean;
  className?: string;
  title?: string;
  "aria-label"?: string;
} & Record<`data-${string}`, string | undefined>) {
  const options = useMemo(
    () => [
      ...(extraOptions ?? []),
      ...pickable(users, value).map((u) => ({
        value: u.id,
        label: u.name,
        icon: <Avatar name={u.name} avatarUrl={u.avatarUrl} size={18} />,
      })),
    ],
    [users, extraOptions, value]
  );
  return (
    <SearchableSelect
      options={options}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      emptyLabel={emptyLabel}
      disabled={disabled}
      className={className}
      title={title}
      {...rest}
    />
  );
}
