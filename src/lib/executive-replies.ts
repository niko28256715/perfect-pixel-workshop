export function parseExplicitMutationCommand(text: string) {
  const match = text.trim().match(/^(mutation|code_edit):\s*([\s\S]+)$/i);
  const body = match?.[2]?.trim();
  if (!body) return null;
  return {
    kind: match?.[1]?.toLowerCase() === "code_edit" ? ("code_edit" as const) : ("mutation" as const),
    body,
  };
}

/** Spoken responses are bounded independently of model compliance. */
export function conciseExecutiveReply(raw: string): string {
  const text = raw
    .replace(/\[HERMES_SKILL:\s*{[\s\S]*?}\s*\]/gi, "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/\bOPEN_CHECKOUT\b/g, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/^\s*(?:[-*#]+|\d+[.)])\s*/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  const segments = Array.from(
    new Intl.Segmenter("en", { granularity: "sentence" }).segment(text),
    (segment) => segment.segment.trim(),
  );
  const clean = segments.filter(
    (sentence) =>
      !/software system|blanket permission|(?:don't|do not) have feelings|as an ai\b/i.test(
        sentence,
      ),
  );
  return (
    clean
      .slice(0, 2)
      .map((sentence) => {
        const words = sentence.split(/\s+/);
        if (words.length <= 28) return sentence;
        return `${words.slice(0, 28).join(" ").replace(/[,;:—-]+$/, "")}.`;
      })
      .join(" ") || "I’m here. What should we focus on next?"
  );
}
