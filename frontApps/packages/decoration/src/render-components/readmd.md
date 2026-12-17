___该文件夹下的组件应该和前台的同级目录的组件保持一致,直接复制粘贴过来___

`common-components`: 通用组件
所有的项目装修组件都可以使用它

`buiness-components`:业务组件
需要指定在那些项目中使用

---

维护说明（2026-12-17 清空重写）

原有通用组件已全部移除（image / image-modal / images-card / images-side-slide /
jump-card / notice / placeholder / quick-link / rich-text / search / slidable-tile /
sub-title / swiper / title / video / view-tab / slots / _template），组件目录待按新设计重写。

约定：
- 新增组件放 `common-components/<name>/index.ts|tsx`，默认导出 `defineDecorationComponent({...})` 的结果；
- `index.ts` 必须有 `key` / `name` / `type`，`render` 返回动态 import 的组件包；
- `index.ts` 里的 glob 自动收集机制未改动，新增目录即自动注册，无需改注册表；
- 前台渲染端如需同款组件，仍需保持与 `canvas-components` 同级目录一致。
