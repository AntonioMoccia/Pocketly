"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Select } from "@/components/ui";

/**
 * Filtro a tendina della lista movimenti: cambia un parametro dell'indirizzo
 * e lascia gli altri come sono, cosi filtri rapidi e tendine si combinano.
 */
export function FilterSelect({
  param,
  label,
  allLabel,
  options,
}: {
  param: "account" | "envelope" | "category";
  label: string;
  allLabel: string;
  /** Con `group` le voci si raccolgono sotto un titolo (Spese, Entrate). */
  options: { id: string; name: string; group?: string }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const value = params.get(param) ?? "";

  return (
    <Select
      aria-label={label}
      value={value}
      onChange={(event) => {
        const next = new URLSearchParams(params.toString());
        if (event.target.value) next.set(param, event.target.value);
        else next.delete(param);
        const search = next.toString();
        router.push(search ? `${pathname}?${search}` : pathname);
      }}
      className="h-10 w-auto rounded-full pr-9 text-sm"
    >
      <option value="">
        {label}: {allLabel}
      </option>
      {options.some((option) => option.group)
        ? [...new Set(options.map((option) => option.group ?? ""))].map((group) => (
            <optgroup key={group} label={group}>
              {options
                .filter((option) => (option.group ?? "") === group)
                .map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
            </optgroup>
          ))
        : options.map((option) => (
            <option key={option.id} value={option.id}>
              {label}: {option.name}
            </option>
          ))}
    </Select>
  );
}
