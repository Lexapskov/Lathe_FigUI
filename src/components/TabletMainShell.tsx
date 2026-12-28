import { DRO } from './DRO'
import { TabletJogPad } from './JogPad'
import { CollapsibleOverrides } from './CollapsibleOverrides'
import { TabletAccordion } from './TabletAccordion'
import { TabletCompactLandscapeLayout } from './TabletCompactLandscapeLayout'
import { PluginFrame } from './PluginFrame'
import type { Plugin } from '../types'
import type { TabletTabId } from '../lib/tabletTabs'
import { useIsCompactLandscape } from '../lib/viewport'

interface TabletMainShellProps {
  tabletTab: TabletTabId
  setTabletTab: (tab: TabletTabId) => void
  onLaunchPanel?: (plugin: Plugin) => void
  jogPlugin: Plugin | null
  onCloseJogPlugin: () => void
  workspacePlugin: Plugin | null
  onCloseWorkspacePlugin: () => void
  controlsPlugin: Plugin | null
  onCloseControlsPlugin: () => void
}

const TABLET_LEFT_COLUMN_CLASS =
  'flex flex-col gap-2 portrait:shrink-0 landscape:flex-1 landscape:basis-1/2 landscape:min-h-0 landscape:overflow-y-auto pr-0.5'

function TabletLeftColumn({
  jogPlugin,
  onCloseJogPlugin,
}: {
  jogPlugin: Plugin | null
  onCloseJogPlugin: () => void
}) {
  const contentDirection = typeof document === 'undefined' ? 'ltr' : (document.documentElement.dir || 'ltr')
  return (
    <div dir={contentDirection} className={TABLET_LEFT_COLUMN_CLASS}>
      <div className="shrink-0 min-w-0">
        <DRO isTablet />
      </div>
      <div className="flex-1 flex flex-col min-w-0 min-h-[340px]">
        {jogPlugin ? (
          <div className="panel flex flex-col h-full min-h-0 overflow-hidden">
            <PluginFrame plugin={jogPlugin} onClose={onCloseJogPlugin} inline />
          </div>
        ) : (
          <TabletJogPad />
        )}
      </div>
      <CollapsibleOverrides isTablet />
    </div>
  )
}

export function TabletMainShell({
  tabletTab,
  setTabletTab,
  onLaunchPanel,
  jogPlugin,
  onCloseJogPlugin,
  workspacePlugin,
  onCloseWorkspacePlugin,
  controlsPlugin,
  onCloseControlsPlugin,
}: TabletMainShellProps) {
  const isCompactLandscape = useIsCompactLandscape()
  const contentDirection = typeof document === 'undefined' ? 'ltr' : (document.documentElement.dir || 'ltr')

  if (isCompactLandscape) {
    return (
      <TabletCompactLandscapeLayout
        tabletTab={tabletTab}
        setTabletTab={setTabletTab}
        onLaunchPanel={onLaunchPanel}
        jogPlugin={jogPlugin}
        onCloseJogPlugin={onCloseJogPlugin}
        workspacePlugin={workspacePlugin}
        onCloseWorkspacePlugin={onCloseWorkspacePlugin}
        controlsPlugin={controlsPlugin}
        onCloseControlsPlugin={onCloseControlsPlugin}
      />
    )
  }

  const shellClass =
    'flex-1 min-h-[0px] flex portrait:flex-col landscape:flex landscape:flex-row gap-3 p-3 overflow-y-auto landscape:overflow-hidden'

  if (workspacePlugin) {
    return (
      <div dir="ltr" className={shellClass}>
        <TabletLeftColumn jogPlugin={jogPlugin} onCloseJogPlugin={onCloseJogPlugin} />
        <div dir={contentDirection} className="panel flex flex-col landscape:flex-1 landscape:basis-1/2 landscape:min-h-0 portrait:min-h-[55vh] landscape:overflow-hidden">
          <PluginFrame plugin={workspacePlugin} onClose={onCloseWorkspacePlugin} inline />
        </div>
      </div>
    )
  }

  if (controlsPlugin) {
    return (
      <div dir="ltr" className={shellClass}>
        <div dir={contentDirection} className="panel flex flex-col portrait:shrink-0 landscape:flex-1 landscape:basis-1/2 landscape:min-h-0 portrait:min-h-[55vh] landscape:overflow-hidden">
          <PluginFrame plugin={controlsPlugin} onClose={onCloseControlsPlugin} inline />
        </div>
        <TabletAccordion
          tabletTab={tabletTab}
          setTabletTab={setTabletTab}
          onLaunchPanel={onLaunchPanel}
        />
      </div>
    )
  }

  return (
    <div dir="ltr" className={shellClass}>
      <TabletLeftColumn jogPlugin={jogPlugin} onCloseJogPlugin={onCloseJogPlugin} />
      <div className="flex flex-col flex-1 min-h-0 portrait:min-h-[58vh] portrait:shrink-0"><TabletAccordion tabletTab={tabletTab} setTabletTab={setTabletTab} onLaunchPanel={onLaunchPanel} /></div>
    </div>
  )
}
