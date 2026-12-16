import { defineComponent, type PropType } from 'vue'
import type { Tab } from '@/stores/tabs'
import TextView from './text/TextView'
import MarkdownView from './markdown/MarkdownView'
import CsvView from './csv/CsvView'
import SheetView from './sheet/SheetView'
import WordView from './word/WordView'
import XmindView from './xmind/XmindView'
import PdfView from './pdf/PdfView'
import ImageView from './image/ImageView'
import HexView from './hex/HexView'
import MediaView from './media/MediaView'
import ModelView from './model/ModelView'
import './ViewerHost.scss'

export default defineComponent({
  name: 'ViewerHost',
  props: { tab: { type: Object as PropType<Tab>, required: true } },
  setup(props) {
    return () => (
      <div class="viewer-host">
        {props.tab.missing ? (
          <div class="pending">
            <p class="pending-title">{props.tab.name}</p>
            <p class="pending-sub error">{props.tab.error ?? '文件不存在或已被移动'}</p>
          </div>
        ) : props.tab.kind === 'text' ? (
          <TextView tab={props.tab} />
        ) : props.tab.kind === 'markdown' ? (
          <MarkdownView tab={props.tab} />
        ) : props.tab.kind === 'csv' ? (
          <CsvView tab={props.tab} />
        ) : props.tab.kind === 'sheet' ? (
          <SheetView tab={props.tab} />
        ) : props.tab.kind === 'word' ? (
          <WordView tab={props.tab} />
        ) : props.tab.kind === 'xmind' ? (
          <XmindView tab={props.tab} />
        ) : props.tab.kind === 'pdf' ? (
          <PdfView tab={props.tab} />
        ) : props.tab.kind === 'image' ? (
          <ImageView tab={props.tab} />
        ) : props.tab.kind === 'media' ? (
          <MediaView tab={props.tab} />
        ) : props.tab.kind === 'model' ? (
          <ModelView tab={props.tab} />
        ) : props.tab.kind === 'binary' ? (
          <HexView tab={props.tab} />
        ) : (
          <div class="pending">
            <p class="pending-title">{props.tab.name}</p>
            {props.tab.error && <p class="pending-sub error">{props.tab.error}</p>}
          </div>
        )}
      </div>
    )
  },
})
