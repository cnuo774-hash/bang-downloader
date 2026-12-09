import { EventsOff, EventsOn } from '../wailsjs/runtime/runtime'
import {
  Add,
  AddWithSources,
  ChooseOutput,
  ChooseTorrent,
  Config,
  ListTasks,
  OpenOutput,
  Pause,
  Remove,
  Resume,
  SaveSettings,
  SetAppearance
} from '../wailsjs/go/main/App'

import type { Task, TaskEvent, TaskPage } from './taskStore'
export type { Task, TaskEvent, TaskPage } from './taskStore'
export type Appearance = 'kisaki' | 'simple'
export type PublicConfig = Omit<
  Awaited<ReturnType<typeof Config>>,
  'appearance'
> & {
  appearance: Appearance
}

export const backend = {
  add: (source: string, output: string) => Add(source, output) as Promise<Task>,
  addWithSources: (sources: string[], output: string) =>
    AddWithSources(sources, output) as Promise<Task>,
  config: () => Config() as Promise<PublicConfig>,
  setAppearance: (appearance: Appearance) => SetAppearance(appearance),
  list: (offset = 0, limit = 100) =>
    ListTasks(offset, limit) as Promise<TaskPage>,
  saveSettings: (output: string, maxDownload: string) =>
    SaveSettings(output, maxDownload),
  openOutput: () => OpenOutput(),
  chooseTorrent: () => ChooseTorrent(),
  chooseOutput: () => ChooseOutput(),
  pause: (id: string) => Pause(id),
  resume: (id: string) => Resume(id),
  remove: (id: string) => Remove(id),
  onTask: (handler: (event: TaskEvent) => void) => {
    EventsOn('task:update', handler)
    return () => EventsOff('task:update')
  }
}
