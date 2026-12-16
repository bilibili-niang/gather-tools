using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 统一日志包装：按 tag 分类，运行时可通过 <see cref="Enabled"/> 关闭普通日志。
    /// 普通日志只在编辑器与 Development 构建中输出，Error 始终输出。
    /// </summary>
    public static class GameLog
    {
        /// <summary>普通日志总开关（排查问题时可在 Debugger 面板中切换）。</summary>
        public static bool Enabled = true;

        public static void Info(string tag, string message)
        {
#if UNITY_EDITOR || DEVELOPMENT_BUILD
            if (!Enabled) return;
            Debug.Log($"[{tag}] {message}");
#endif
        }

        public static void Warn(string tag, string message)
        {
#if UNITY_EDITOR || DEVELOPMENT_BUILD
            if (!Enabled) return;
            Debug.LogWarning($"[{tag}] {message}");
#endif
        }

        public static void Error(string tag, string message)
        {
            Debug.LogError($"[{tag}] {message}");
        }
    }
}
