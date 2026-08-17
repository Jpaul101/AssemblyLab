Three quiz-builder improvements in teacherQuiz-create.html (all in the inline builder script + one markup addition):

## 1. Edit existing items in place (no more delete-and-retype)
- Track `editingIndex` (null = adding, number = editing that item).
- Each question card in the list gets an **Edit** button (pencil) next to the existing delete button → `startEditQuestion(idx)` opens the editor with the type, prompt, points, and per-type fields pre-filled (MC options + correct radio, True/False selection, short-answer/code answer).
- Editor title shows "Edit <Type> Question" and the button reads "Update Item"; saving replaces the item in place (keeping its stable id). "Change Type"/cancel returns to add-mode. Deleting or clearing all resets edit state.

## 2. Clean new items (no leftovers from the previous item)
- New `resetEditorFields()` clears everything: prompt, points, all four MC option inputs, correct-answer radio back to A, True/False back to True (button states included), and the short-answer/code answer field.
- `openEditor()` always resets before showing the editor, so a new item starts completely empty. (This was the bug: only the prompt was cleared, so the last item's options/answers leaked into the next one.)

## 3. Quick Fill chips for repeated choices
- A small chip row above the MC options: **True / False**, **Yes / No**, **AX / BX / CX / DX** (common 8086 register answers), and **"Reuse last options"** — one click fills the four option inputs from the most recent multiple-choice question in the quiz, so recurring choice sets never need retyping. The correct-answer radio stays wherever it is, so teachers just adjust it if needed.

## Verify
- Inline-script syntax check (node --check on extracted blocks).
- You re-test: add an item, add a second (fields start empty), edit the first from the list, use a Quick Fill chip.