// The line for a column that there no longer is, until it has been read.
import { notice } from "./account.ts";
import { goneColumns, withoutGone, type Layout } from "./columns.ts";
import { own } from "./keep.ts";

export function sayGone(view: Layout): Layout {
  const gone = goneColumns(view);
  if (gone) notice(gone, false, () => own.setItem("stock-columns", JSON.stringify(withoutGone(view))));
  return view;
}
