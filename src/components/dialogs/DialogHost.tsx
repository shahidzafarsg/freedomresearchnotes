import { useUi } from '../../store/ui'
import { ConfirmDialog, NewProjectDialog, ProjectPropsDialog, PromptDialog, WebsiteDialog } from './BasicDialogs'
import { AboutDialog } from './AboutDialog'
import { DetailsDialog } from './DetailsDialog'
import { ExportDialog } from './ExportDialog'
import { HelpDialog } from './HelpDialog'
import { PreferencesDialog } from './PreferencesDialog'
import { ZoteroDialog } from './ZoteroDialog'

/** The dialog that is open, if any. One at a time. */
export default function DialogHost() {
  const dialog = useUi((s) => s.dialog)
  if (!dialog) return null
  const props = dialog.props ?? {}
  const key = dialog.nonce
  switch (dialog.kind) {
    case 'confirm':
      return <ConfirmDialog key={key} props={props} />
    case 'prompt':
      return <PromptDialog key={key} props={props} />
    case 'newProject':
      return <NewProjectDialog key={key} />
    case 'saveAs':
      return <NewProjectDialog key={key} saveAs />
    case 'website':
      return <WebsiteDialog key={key} props={props} />
    case 'projectProps':
      return <ProjectPropsDialog key={key} />
    case 'export':
      return <ExportDialog key={key} props={props} />
    case 'details':
      return <DetailsDialog key={key} props={props} />
    case 'preferences':
      return <PreferencesDialog key={key} />
    case 'about':
      return <AboutDialog key={key} />
    case 'help':
      return <HelpDialog key={key} props={props} />
    case 'zotero':
      return <ZoteroDialog key={key} props={props} />
    default:
      return null
  }
}
