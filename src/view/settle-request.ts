// Release the pending UI state even if a response or its error handler fails.
const settleRequest = async (
  perform: () => Promise<void>,
  onFailure: (cause: unknown) => void,
  onSettled: () => void,
): Promise<void> => {
  try {
    await perform();
  } catch (error) {
    onFailure(error);
  } finally {
    onSettled();
  }
};

export { settleRequest };
