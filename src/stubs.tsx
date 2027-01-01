import type { CSSProperties, ReactNode } from "react";

// Standalone replacements for the Muse space SDK layout helpers.
export function SafeAreaTopScrim({
  backgroundColor,
}: {
  backgroundColor?: string;
}) {
  return (
    <div
      aria-hidden
      style={{
        height: "env(safe-area-inset-top, 0px)",
        backgroundColor,
      }}
    />
  );
}

function OneScreenRoot({
  maxWidth,
  className,
  children,
}: {
  maxWidth?: string;
  className?: string;
  children: ReactNode;
}) {
  const style: CSSProperties = {
    maxWidth,
    marginInline: "auto",
    minHeight: "100dvh",
    display: "flex",
    flexDirection: "column",
    width: "100%",
  };
  return (
    <div className={className} style={style}>
      {children}
    </div>
  );
}

function OneScreenFill({
  scroll,
  className,
  children,
}: {
  scroll?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={className}
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: scroll ? "auto" : undefined,
      }}
    >
      {children}
    </div>
  );
}

export const OneScreen = Object.assign(OneScreenRoot, {
  Fill: OneScreenFill,
});
