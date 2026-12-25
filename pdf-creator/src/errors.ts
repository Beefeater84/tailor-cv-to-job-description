/** The input or the environment does not allow to make the PDF. The message is for the user. */
export class PdfCreatorError extends Error {
  override name = "PdfCreatorError";
}
