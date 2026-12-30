import { runPreLlmSafetyScreen } from "./safety";

// Restrict automatic repairs to explicit, adjacent restatements. Never execute spoken commands.
export function reviewDictation(original: string) {
  const screen = runPreLlmSafetyScreen(original);
  const edits: { start: number; end: number; removed: string }[] = [];
  const unchanged = {
    draft: original,
    edits: [],
    needs_confirmation: true,
    cleanup_status: "review",
    protected: screen.pre_screen_sensitive,
  };
  if (
    screen.pre_screen_sensitive ||
    screen.prompt_injection_detected ||
    /["“”]|(?:cancel|scratch|delete) (?:this|that|it|out)|रद्द|हटाओ/iu.test(original)
  )
    return unchanged;
  let mask = original;
  function remove(pattern: RegExp) {
    for (const match of mask.matchAll(pattern)) {
      const start = match.index,
        end = start + match[0].length;
      edits.push({ start, end, removed: original.slice(start, end) });
      mask = mask.slice(0, start) + " ".repeat(end - start) + mask.slice(end);
    }
  }
  remove(/(?<![\p{L}\p{M}\p{N}])(u+h+|u+m+|erm+|अं+|उम्+|उम|हम्म)(?![\p{L}\p{M}\p{N}])[,， ]*/giu);
  remove(/(?<![\p{L}\p{M}\p{N}])(hm+|mm+|aa+h+|अँ+|आं+)(?![\p{L}\p{M}\p{N}])[,， ]*/giu);
  remove(/,\s*(?:you know|like)\s*,/giu);
  // Only small English words stutter without meaning; Hindi and Marathi repeat words on purpose.
  remove(/\b(the|a|an|is|and|to|of) (?=\1\b)/giu);
  remove(/^\s*(?:(?:ok(?:ay)?|actually|sorry)[, ]+)+(?=\S)/giu);
  remove(
    /^\s*(?:there is (?:a )?)?([\p{L} ]{3,45}?)\s*,\s*(?:sorry[\s,]+)+not \1\s*,\s*(?=(?:the |a )?\p{L})/giu,
  );
  remove(/^\s*[^,।\d]{1,24}(?:जवळ|के पास),\s*(?:नाही|नहीं),\s*(?=\S)/gu);
  const draft = mask
    .replace(/\s+([,.;!?।])/gu, "$1")
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/^[a-z]/, (s) => s.toUpperCase());
  if (
    !draft ||
    /\b(?:sorry|instead|i mean|correction)\b|माफ|म्हणजे|नहीं,\s|नाही,\s/iu.test(draft) ||
    runPreLlmSafetyScreen(draft).pre_screen_sensitive !== screen.pre_screen_sensitive ||
    original.match(/\p{N}+/gu)?.join("|") !== draft.match(/\p{N}+/gu)?.join("|")
  )
    return unchanged;
  return {
    draft,
    edits,
    needs_confirmation: false,
    cleanup_status: edits.length ? "cleaned" : "original",
    protected: false,
  };
}
