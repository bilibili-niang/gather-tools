/**
 * 夸克播放配置页
 * 路由：/setting/quark-play
 * 职责：配置夸克网盘在线播放所需的登录态，并展示配置状态与更新时间
 * 数据源：夸克播放配置读取、保存接口
 */
import { defineComponent, ref, onMounted } from "vue";
import { Button, message } from "@pkg/ui";
import { formatDate } from '@pkg/core';
import { adminGetQuarkPlayConfig, adminSaveQuarkPlayConfig } from "@/api/share";
import type { RouteMeta } from "@/router/routeMeta";
import "./index.scss";
import { useI18n } from "vue-i18n";

export const routeMeta: RouteMeta = {
  title: "夸克播放配置",
  description: "配置夸克网盘登录 cookie，启用资源详情页文件树在线播放。",
  keywords: ["夸克", "在线播放", "cookie"],
  order: 11,
  requiresAuth: true,
  role: "admin",
};

export default defineComponent({
  name: "QuarkPlaySetting",
  setup() {
    const { t } = useI18n();
    // ---- 页面状态：配置状态、预览、更新时间、加载与保存态、待保存 cookie ----
    const configured = ref(false);
    const cookiePreview = ref("");
    const updatedAt = ref<string | null>(null);
    const loading = ref(true);
    const saving = ref(false);
    const cookieInput = ref("");

    // ---- 配置读取 ----
    const fetchConfig = async () => {
      loading.value = true;
      try {
        const res = await adminGetQuarkPlayConfig();
        if (res?.isSuccess()) {
          const data = res.getData();
          if (!data) return;
          configured.value = data.configured;
          cookiePreview.value = data.cookiePreview;
          updatedAt.value = data.updatedAt;
        }
      } finally {
        loading.value = false;
      }
    };
    onMounted(fetchConfig);

    // ---- 保存登录态配置 ----
    const handleSave = async () => {
      if (!cookieInput.value.trim()) {
        message.warning("请先粘贴夸克整串 cookie");
        return;
      }
      saving.value = true;
      try {
        const res = await adminSaveQuarkPlayConfig(cookieInput.value);
        if (res?.isSuccess()) {
          cookieInput.value = "";
          await fetchConfig();
        }
      } finally {
        saving.value = false;
      }
    };

    return () => (
      <div class="quark-play-setting">
        <div class="quark-play-setting__header">
          <div>
            <p>{t("setting.provider.quark.desc")}</p>
          </div>
        </div>

        <div class="quark-play-setting__panel">
          <div class="quark-play-setting__status">
            {loading.value ? (
              <span class="quark-play-setting__status-text">{t("setting.provider.quark.loading")}</span>
            ) : configured.value ? (
              <>
                <span class="quark-play-setting__badge quark-play-setting__badge--on">{t("setting.provider.quark.configured")}</span>
                <span class="quark-play-setting__preview">{cookiePreview.value}</span>
                {updatedAt.value && (
                  <span class="quark-play-setting__time">{t("setting.provider.quark.updatedAt", { time: formatDate(updatedAt.value) })}</span>
                )}
              </>
            ) : (
              <>
                <span class="quark-play-setting__badge quark-play-setting__badge--off">{t("setting.provider.quark.notConfigured")}</span>
                <span class="quark-play-setting__status-text">{t("setting.provider.quark.hintBeforePlay")}</span>
              </>
            )}
          </div>

          <div class="quark-play-setting__steps">
            <span>{t("setting.provider.quark.howto")}</span>
          </div>

          <textarea
            class="quark-play-setting__input"
            v-model={cookieInput.value}
            rows={4}
            placeholder="粘贴夸克整串 cookie（__pus=…; __puus=…; …）"
            spellcheck={false}
          />

          <div class="quark-play-setting__actions">
            <Button type="primary" loading={saving.value} onClick={handleSave}>
              {t("setting.provider.quark.saveCookie")}
            </Button>
          </div>

          <p class="quark-play-setting__hint">
            {t("setting.provider.quark.cookieHint")}
          </p>
        </div>
      </div>
    );
  },
});
