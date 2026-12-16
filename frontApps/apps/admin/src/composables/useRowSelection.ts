/**
 * useRowSelection — SearchTable 多选状态统一收敛（§17.3）
 *
 * 收敛 share/list、items、report、review 四页逐字重复的
 * 「selectedRowKeys ref + makeRowSelection + clearSelection」样板。
 * table 配置仍须为函数式，rowSelection 每次渲染调用 makeRowSelection() 取最新值。
 */
import { ref } from "vue";

export const useRowSelection = () => {
  const selectedRowKeys = ref<string[]>([]);
  const makeRowSelection = () => ({
    selectedRowKeys: selectedRowKeys.value,
    onChange: (keys: (string | number)[]) => {
      selectedRowKeys.value = keys.map(String);
    },
  });
  const clearSelection = () => {
    selectedRowKeys.value = [];
  };
  return { selectedRowKeys, makeRowSelection, clearSelection };
};
