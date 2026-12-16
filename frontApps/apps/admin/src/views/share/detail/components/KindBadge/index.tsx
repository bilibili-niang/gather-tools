import { defineComponent, computed, PropType } from "vue";
import type { ResourceKind } from "../../utils";
import { bridgeT } from "@pkg/utils";
import "./index.scss";

/** 类型徽章文案 key（与 utils 的 KIND_TAG_NAMES 新增类型时同步登记）；中文原文作桥未注册时的兜底 */
const KIND_LABEL: Record<ResourceKind, string> = {
  game: "游戏资源",
  film: "影片资源",
  tv: "剧集资源",
  anime: "动漫资源",
  book: "图书资源",
  course: "课程资源",
  software: "软件资源",
};

const kindLabelKey = (kind: ResourceKind) => `sharePublic.card.kind.${kind}`;

/** 手绘线性图标（24 viewBox / stroke currentColor），随徽章底色取字色 */
const KindGlyph = defineComponent({
  name: "KindGlyph",
  props: { kind: { type: String as PropType<ResourceKind>, required: true } },
  setup(props) {
    // as const：SVGAttributes 的 stroke-linecap/linejoin 是字面量联合，宽 string 不兼容，需保留字面量类型
    const frame = {
      width: "1em",
      height: "1em",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": 1.8,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    } as const;
    return () => {
      switch (props.kind) {
        case "game":
          return (
            <svg {...frame}>
              <path d="M6.6 7.5h10.8c2.6 0 4.6 2.1 4.6 4.6v2.6a3.3 3.3 0 0 1-5.9 2l-1.2-1.6H9.1l-1.2 1.6a3.3 3.3 0 0 1-5.9-2v-2.6c0-2.5 2-4.6 4.6-4.6z" />
              <path d="M8 10.4v3.6M6.2 12.2h3.6" />
              <path d="M16 10.8v.01M18.2 13v.01" />
            </svg>
          );
        case "film":
          return (
            <svg {...frame}>
              <path d="M4 8.2h16V19a1.2 1.2 0 0 1-1.2 1.2H5.2A1.2 1.2 0 0 1 4 19V8.2z" />
              <path d="M4 8.2 5.4 4.4h13.2L20 8.2M8.9 4.4 7.5 8.2M13.6 4.4l-1.4 3.8M18.3 4.4l-1.4 3.8" />
            </svg>
          );
        case "tv":
          return (
            <svg {...frame}>
              <rect x="3.2" y="7.2" width="17.6" height="13" rx="1.8" />
              <path d="M8.6 2.6 12 7.2l3.4-4.6" />
            </svg>
          );
        case "anime":
          return (
            <svg {...frame}>
              <path d="M12 3.4c.7 4.2 2.4 5.9 6.6 6.6-4.2.7-5.9 2.4-6.6 6.6-.7-4.2-2.4-5.9-6.6-6.6 4.2-.7 5.9-2.4 6.6-6.6z" />
              <path d="M18.6 15.4c.3 1.9 1.1 2.7 3 3-1.9.3-2.7 1.1-3 3-.3-1.9-1.1-2.7-3-3 1.9-.3 2.7-1.1 3-3z" />
            </svg>
          );
        case "book":
          return (
            <svg {...frame}>
              <path d="M12 6.2C10.2 4.7 7.8 4.2 4 4.2v13.6c3.8 0 6.2.5 8 2 1.8-1.5 4.2-2 8-2V4.2c-3.8 0-6.2.5-8 2z" />
              <path d="M12 6.2v13.6" />
            </svg>
          );
        case "course":
          return (
            <svg {...frame}>
              <path d="M2.6 9.4 12 5l9.4 4.4L12 13.8 2.6 9.4z" />
              <path d="M6.6 11.4v4c3.3 2.3 7.5 2.3 10.8 0v-4M21.4 9.4v4.8" />
            </svg>
          );
        case "software":
          return (
            <svg {...frame}>
              <path d="m12 3 8 4.4v9.2L12 21l-8-4.4V7.4L12 3z" />
              <path d="m4.4 7.6 7.6 4.2 7.6-4.2M12 11.8V21" />
            </svg>
          );
      }
    };
  },
});

/** 资源类型徽章：kind 底色贴纸（配色由页面 data-kind 变量驱动），无类型时不渲染 */
export default defineComponent({
  name: "KindBadge",
  props: {
    kind: { type: String as PropType<ResourceKind>, required: true },
  },
  setup(props) {
    const label = computed(() => bridgeT(kindLabelKey(props.kind), KIND_LABEL[props.kind]));
    return () => (
      <span class="kind-badge">
        <KindGlyph kind={props.kind} />
        {label.value}
      </span>
    );
  },
});
