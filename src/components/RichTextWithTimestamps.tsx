import React from "react";

interface RichTextWithTimestampsProps {
  text: string;
  className?: string;
}

const TIMESTAMP_REGEX = /(\[\d{2}:\d{2}\])/g;

export const RichTextWithTimestamps: React.FC<RichTextWithTimestampsProps> = ({
  text,
  className = "",
}) => {
  const parts = text.split(TIMESTAMP_REGEX);

  return (
    <p className={className}>
      {parts.map((part, idx) => {
        if (/^\[\d{2}:\d{2}\]$/.test(part)) {
          return (
            <span
              key={idx}
              className="font-mono text-[12px] leading-[16px] font-medium tabular-nums bg-light-surface border border-light-border px-1 py-0.5 rounded-[6px] text-light-on-surface mx-0.5"
            >
              {part}
            </span>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </p>
  );
};
