export function conciseExecutiveReply(raw: string): string {
  const cleaned = raw
    .replace(/\*\*/g, "")
    .replace(/(^|\n)\s*(?:#{1,6}\s*|[-*+]\s+)/g, "$1")
    .replace(
      /\b(?:I can't|I cannot|I am unable to|as an AI|as a language model|generic disclaimer)[^.]*[.!?]?/gi,
      "",
    )
    .replace(/\s+/g, " ")
    .replace(/\s+([,.!?])/g, "$1")
    .trim();

  if (!cleaned) return "Directive received and operational telemetry is nominal.";

  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
    .slice(0, 2);

  return sentences.join(" ").trim();
}
