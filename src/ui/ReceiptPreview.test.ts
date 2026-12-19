import { expect, it, vi } from "vitest";
import { receiptEvents } from "./ReceiptPreview";

vi.mock("react", () => ({}));

function transfer(...files: Pick<File, "type" | "size">[]) {
  const data = { files, types: files.length ? ["Files"] : ["text/plain"] };
  return {
    clipboardData: data, dataTransfer: data,
    preventDefault: vi.fn(), stopPropagation: vi.fn(),
  } as unknown as ClipboardEvent & DragEvent;
}
const image = { type: "image/png", size: 120 };

it("leaves text-only input to the editor", () => {
  const attach = vi.fn();
  const handlers = receiptEvents(attach, vi.fn(), false);
  const text = transfer();
  handlers.onPaste(text);
  handlers.onDragOver(text);
  handlers.onDrop(text);
  expect(text.preventDefault).not.toHaveBeenCalled();
  expect(attach).not.toHaveBeenCalled();
});

it("validates one file for both paste and drop and ignores input during a request", () => {
  const attach = vi.fn();
  const error = vi.fn();
  const handlers = receiptEvents(attach, error, false);
  const paste = transfer(image);
  handlers.onPaste(paste);
  expect(paste.preventDefault).toHaveBeenCalledOnce();
  expect(attach).toHaveBeenCalledWith(image);
  handlers.onDrop(transfer({ type: "application/pdf", size: 20 * 1024 * 1024 }));
  handlers.onDrop(transfer(image, image));
  handlers.onPaste(transfer({ ...image, size: 0 }));
  handlers.onPaste(transfer({ ...image, size: 20 * 1024 * 1024 + 1 }));
  handlers.onDrop(transfer({ ...image, type: "image/svg+xml" }));
  receiptEvents(attach, error, true).onDrop(transfer(image));
  expect(error).toHaveBeenCalledTimes(4);
  expect(attach).toHaveBeenCalledTimes(2);
});
