import { Kbd } from './ui/kbd'
import { Modal } from './ui/modal'

const groups = [
  {
    title: 'Everywhere',
    keys: [
      ['Ctrl / ⌘ K', 'Search and commands'],
      ['C', 'New issue or todo'],
      ['Alt T', 'New todo'],
      ['G I', 'Go to inbox'],
      ['G W', 'Go to My work'],
      ['G S', 'Go to statistics'],
      ['G 1–9', 'Go to a project'],
      ['Ctrl / ⌘ B', 'Toggle sidebar'],
      ['⇧ D', 'Toggle dark mode'],
      ['Ctrl / ⌘ Enter', 'Save text'],
      ['?', 'Keyboard shortcuts'],
    ],
  },
  {
    title: 'Selected issue or todo',
    keys: [
      ['J / K', 'Next / previous'],
      ['Enter', 'Open details'],
      ['R', 'Write a comment'],
      ['X', 'Mark as done'],
      ['S', 'Change status'],
      ['A', 'Assign'],
      ['D', 'Set due date'],
      ['H', 'Snooze'],
      ['P', 'Set priority'],
      ['L', 'Set labels'],
      ['M', 'Move todo to a project'],
      ['E', 'Mark as read in the inbox'],
      ['Z', 'Undo the last change'],
      ['Esc', 'Close details'],
    ],
  },
  {
    // Every shortcut for one item then changes all selected ones.
    title: 'Several items in a list',
    keys: [
      ['V', 'Select the row'],
      ['⇧ J / ⇧ K', 'Select the next / previous row too'],
      ['⇧ Click', 'Select everything up to a row'],
      ['Esc', 'Clear the selection'],
    ],
  },
]

export function Shortcuts({ close }: { close: () => void }) {
  return (
    <Modal title="Keyboard shortcuts" onClose={close}>
      <div className="grid gap-6 p-5 sm:grid-cols-2">
        {groups.map((group) => (
          <section key={group.title}>
            <h3 className="mb-2 text-xs font-medium text-subtle">{group.title}</h3>
            <dl className="grid gap-1.5 text-[13px]">
              {group.keys.map(([keys, label]) => (
                <div key={keys} className="flex min-h-6 items-center justify-between gap-3">
                  <dt>{label}</dt>
                  <dd>
                    <Kbd>{keys}</Kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  )
}
