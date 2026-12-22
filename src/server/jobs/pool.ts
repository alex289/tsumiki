// Runs tasks with bounded concurrency, so one slow remote host cannot hold up everyone else.
export async function pool(tasks: (() => Promise<void>)[], size: number) {
  const queue = tasks.values()
  const failures: unknown[] = []
  async function run() {
    for (const task of queue)
      try {
        await task()
      } catch (err) {
        failures.push(err)
      }
  }
  await Promise.all(Array.from({ length: size }, run))
  if (failures.length) throw failures[0]
}
