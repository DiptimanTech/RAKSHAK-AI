import packageInfo from "../../../package.json";

const release = packageInfo.version.split(".").slice(0, 2).join(".");

export function VersionBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex shrink-0 items-center rounded-md border border-blue-100 bg-blue-50/70 px-1.5 py-0.5 text-[11px] leading-3.5 font-medium tracking-normal whitespace-nowrap text-blue-800 tabular-nums">
      {compact ? `v${release}` : `Version ${release}`}
    </span>
  );
}
