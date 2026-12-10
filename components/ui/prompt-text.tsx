import * as React from "react";
import { parsePinyinMarkup } from "@/lib/prompt-pinyin";

/**
 * Merender teks soal dengan anotasi pinyin di atas kata. Markup:
 * `kata|pinyin|` menjadi <ruby>kata<rt>pinyin</rt></ruby>.
 */
export function PromptText({ text }: { text: string }) {
  const segments = parsePinyinMarkup(text);
  return (
    <>
      {segments.map((segment, index) =>
        segment.type === "ruby" ? (
          <ruby key={index}>
            {segment.word}
            <rt>{segment.pinyin}</rt>
          </ruby>
        ) : (
          <React.Fragment key={index}>{segment.text}</React.Fragment>
        ),
      )}
    </>
  );
}
