const clean = (text: string, isNumeric: boolean) =>
  text.toUpperCase().replace(isNumeric ? /[^0-9]/g : /[^A-Z0-9]/g, "");

interface Edit {
  before: string;
  // Where the caret or selection started in it.
  from: number;
  // What the input has after the edit, and where its caret is.
  text: string;
  caret: number;
  length: number;
  // Whether the code before is known to be wrong, so that typing more starts a new one.
  isWrong: boolean;
  isNumeric?: boolean;
}

// Applies an edit to a code with a fixed length. Typing replaces the character at the caret, because each has a box of its
// own and there's no room to insert one.
export function editCode(edit: Edit) {
  const { before, from, text, caret, length, isWrong, isNumeric = false } = edit;
  const head = clean(text.slice(0, caret), isNumeric);
  const tail = clean(text.slice(caret), isNumeric);
  // An edit leaves what was after the selection as it is, so that says what was selected.
  const end = Math.max(0, before.length - tail.length);
  // Deleting can start before the selection. Characters after its start are new, even if they're the same as before.
  const most = Math.min(end, from);
  let start = 0;
  while (start < most && start < head.length && head[start] === before[start]) start++;
  const added = head.slice(start);

  const at = (code: string, to: number) => ({
    code: code.slice(0, length),
    caret: Math.min(to, length),
  });
  if (added.length >= length) return at(added, length);
  if (start < end || !added) return at(head + tail, head.length);
  if (start === length) return isWrong ? at(added, added.length) : at(before, length);
  return at(head + before.slice(head.length), head.length);
}
