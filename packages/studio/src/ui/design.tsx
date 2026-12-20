// An artboard's design actions in its header: the badge with the latest design-check findings (a
// list; a finding selects its element, "Ask the agent to fix" sends them to the chat) and the
// Design menu (a design pass by the agent). The check itself is the host's: the Studio only shows
// what `StudioProject.findings` gives. A narrow header has them in its "⋯" menu instead
// (`DesignFindingsItems`, `DesignMenuItems`).
import type { DesignFinding } from 'canvas4agents/agent'
import {
  MenuItem,
  MenuLabel,
  MenuSeparator,
  Popover,
  SparkIcon,
  usePopover,
} from 'canvas4agents/react'

/** A design pass the person may ask the agent for. */
export type StudioDesignCommand = { command: string; label: string; hint: string }

export const DESIGN_COMMANDS: readonly StudioDesignCommand[] = [
  {
    command: 'polish',
    label: 'Polish',
    hint: 'A final quality pass: alignment, spacing, consistency, states',
  },
  {
    command: 'critique',
    label: 'Critique',
    hint: 'A design review: the main problems first, each with a fix',
  },
  { command: 'audit', label: 'Audit', hint: 'Accessibility, responsive and performance checks' },
  { command: 'bolder', label: 'Bolder', hint: 'Stronger hierarchy, contrast and personality' },
  { command: 'quieter', label: 'Quieter', hint: 'Calmer colors and less visual noise' },
]

const plural = (count: number) => `${count} finding${count === 1 ? '' : 's'}`

/** "Design check: 3 findings", the badge's name and the list's title. */
export const findingsTitle = (count: number) => `Design check: ${plural(count)}`

/** A finding's second line: its severity, rule and where it is. */
function findingRule(finding: DesignFinding) {
  return `${finding.severity} · ${finding.rule}${finding.nodeId && finding.approximate ? ' · near' : ''}${!finding.nodeId && finding.scope === 'artboard' ? ' · whole artboard' : ''}`
}

/** The findings badge: their count; it opens the list. */
export function DesignFindingsButton({
  findings,
  onFocus,
  onFix,
}: {
  findings: readonly DesignFinding[]
  /** Selects a finding's element on the artboard. */
  onFocus: (finding: DesignFinding) => void
  /** Asks the agent to fix them; without it, no such button. */
  onFix?: () => void
}) {
  const list = usePopover()
  const worst = findings.some((finding) => finding.severity === 'error')
    ? 'error'
    : findings.some((finding) => finding.severity === 'warning')
      ? 'warning'
      : 'info'
  return (
    <>
      <button
        aria-expanded={list.open}
        aria-haspopup="dialog"
        aria-label={findingsTitle(findings.length)}
        className="c4a-studio-action c4a-studio-findings"
        data-severity={worst}
        onClick={() => list.setOpen(!list.open)}
        ref={list.anchor}
        title={findingsTitle(findings.length)}
        type="button"
      >
        <span aria-hidden="true" className="c4a-studio-findings-dot" />
        {findings.length}
      </button>
      <Popover
        align="end"
        anchor={list.anchor}
        className="c4a-studio-findings-list"
        label="Design check"
        onOpenChange={list.setOpen}
        open={list.open}
        role="dialog"
      >
        <p className="c4a-studio-findings-title">{findingsTitle(findings.length)}</p>
        <ul>
          {findings.map((finding, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: findings have no id and keep their order.
            <li key={index}>
              <button
                className="c4a-studio-finding"
                data-severity={finding.severity}
                disabled={!finding.nodeId}
                onClick={() => {
                  list.setOpen(false)
                  onFocus(finding)
                }}
                title={
                  finding.nodeId
                    ? finding.approximate
                      ? 'Select the element it is near'
                      : 'Select the element'
                    : undefined
                }
                type="button"
              >
                <span className="c4a-studio-finding-message">{finding.message}</span>
                <span className="c4a-studio-finding-rule">{findingRule(finding)}</span>
              </button>
            </li>
          ))}
        </ul>
        {onFix ? (
          <button
            className="c4a-studio-findings-fix"
            onClick={() => {
              list.setOpen(false)
              onFix()
            }}
            type="button"
          >
            Ask the agent to fix them
          </button>
        ) : null}
      </Popover>
    </>
  )
}

/** The findings as menu rows (the "⋯" menu of a narrow header); each acts, then `close`s. */
export function DesignFindingsItems({
  findings,
  onFocus,
  onFix,
  close,
}: {
  findings: readonly DesignFinding[]
  onFocus: (finding: DesignFinding) => void
  onFix?: (() => void) | undefined
  close: () => void
}) {
  return (
    <>
      <MenuLabel>{findingsTitle(findings.length)}</MenuLabel>
      {findings.map((finding, index) => (
        <MenuItem
          disabled={!finding.nodeId}
          // biome-ignore lint/suspicious/noArrayIndexKey: findings have no id and keep their order.
          key={index}
          onSelect={() => {
            close()
            onFocus(finding)
          }}
        >
          <span className="c4a-studio-design-item">
            {finding.message}
            <span className="c4a-studio-design-hint">{findingRule(finding)}</span>
          </span>
        </MenuItem>
      ))}
      {onFix ? (
        <>
          <MenuSeparator />
          <MenuItem
            icon={<SparkIcon />}
            onSelect={() => {
              close()
              onFix()
            }}
          >
            Ask the agent to fix them
          </MenuItem>
        </>
      ) : null}
    </>
  )
}

/** The design passes as menu rows; picking one `close`s the menu and asks for it. */
export function DesignMenuItems({
  commands,
  onCommand,
  close,
}: {
  commands: readonly StudioDesignCommand[]
  onCommand: (command: string) => void
  close: () => void
}) {
  return commands.map((item) => (
    <MenuItem
      key={item.command}
      onSelect={() => {
        close()
        onCommand(item.command)
      }}
    >
      <span className="c4a-studio-design-item">
        {item.label}
        <span className="c4a-studio-design-hint">{item.hint}</span>
      </span>
    </MenuItem>
  ))
}

/** The Design menu: a design pass on the artboard, sent to the chat. */
export function DesignMenu({
  commands,
  onCommand,
}: {
  commands: readonly StudioDesignCommand[]
  onCommand: (command: string) => void
}) {
  const menu = usePopover()
  return (
    <>
      <button
        aria-expanded={menu.open}
        aria-haspopup="menu"
        aria-label="Design"
        className="c4a-studio-action"
        onClick={() => menu.setOpen(!menu.open)}
        ref={menu.anchor}
        title="Ask the agent for a design pass on this artboard"
        type="button"
      >
        <SparkIcon className="c4a-action-icon" size={14} />
        <span className="c4a-action-label">Design</span>
      </button>
      <Popover
        align="end"
        anchor={menu.anchor}
        className="c4a-studio-design-menu"
        label="Design"
        onOpenChange={menu.setOpen}
        open={menu.open}
        role="menu"
      >
        <DesignMenuItems
          close={() => menu.setOpen(false)}
          commands={commands}
          onCommand={onCommand}
        />
      </Popover>
    </>
  )
}
