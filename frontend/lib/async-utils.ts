/** Hoisted async try/catch/finally helpers to avoid React Compiler 1.0 TryStatement bailouts. */
export async function runAsyncTask(
    fn: () => Promise<void>,
    onError?: (err: unknown) => void | Promise<void>,
    onFinally?: () => void
): Promise<void> {
    try {
        await fn()
    } catch (err) {
        if (onError) await onError(err)
        else throw err
    } finally {
        onFinally?.()
    }
}

export async function runAsyncResult<T>(
    fn: () => Promise<T>,
    fallback: T,
    onError?: (err: unknown) => void | Promise<void>,
    onFinally?: () => void
): Promise<T> {
    try {
        return await fn()
    } catch (err) {
        if (onError) await onError(err)
        return fallback
    } finally {
        onFinally?.()
    }
}
