import vm from 'node:vm'

const context = vm.createContext({})
const script = new vm.Script('run()')

// Stop synchronous work on untrusted text after a while. V8 also interrupts functions that the
// script calls, so this limits a parser that would otherwise block the only server thread.
export function withBudget<T>(run: () => T, timeout: number): T | undefined {
  context.run = run
  try {
    return script.runInContext(context, { timeout: Math.ceil(timeout) })
  } catch (err) {
    // The timeout error belongs to the script's own realm, so instanceof does not recognise it.
    const { code, name } = Object(err)
    // Extremely nested input overflows the stack instead, which has no code.
    const overflow = name === 'RangeError' && !code
    if (code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT' && !overflow) throw err
  } finally {
    context.run = undefined
  }
}
