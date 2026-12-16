/**
 * BatchSelection — 多选批量操作条统一组件
 *
 * 收敛 share 管理四页（list/items/report/review）镜像的
 * 「已选 N 条 + 操作按钮（插槽）+ 取消选择」工具条。
 * 样式以资源列表版为准（主色底、可换行、移动端按钮均分）。
 */
import { defineComponent } from "vue";
import { useI18n } from "vue-i18n";
import { Button } from "@pkg/ui";
import "./index.scss";

export default defineComponent({
  name: "ShareBatchSelection",
  props: {
    count: { type: Number, required: true },
  },
  emits: ["clear"],
  setup(props, { slots, emit }) {
    const { t } = useI18n()
    return () => (
      <span class="admin-share-batch-selection">
        <span class="admin-share-batch-selection__count">
          {t('shareAdmin.batch.selected', { n: props.count })}
        </span>
        {slots.default?.()}
        <Button type="text" onClick={() => emit("clear")}>
          {t('shareAdmin.batch.cancelSelect')}
        </Button>
      </span>
    );
  },
});
