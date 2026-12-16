using System.Collections;
using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>
    /// timeScale 的唯一授权入口。任何冻结 / 慢动作都必须经过此组件，
    /// 避免暂停、三选一冻结、死亡慢动作互相覆盖。
    /// </summary>
    [DisallowMultipleComponent]
    public class TimeScaleController : MonoBehaviour
    {
        private Coroutine _slowMotionRoutine;

        /// <summary>冻结（三选一 / 暂停）时设为 true，恢复时设为 false。</summary>
        public void SetFrozen(bool frozen)
        {
            StopSlowMotion();
            Time.timeScale = frozen ? 0f : 1f;
        }

        /// <summary>死亡慢动作等短时变速，结束后自动恢复 1 倍速。</summary>
        public void SlowMotion(float scale, float duration)
        {
            StopSlowMotion();
            _slowMotionRoutine = StartCoroutine(SlowMotionRoutine(scale, duration));
        }

        /// <summary>立即恢复正常速度（重开场景前调用）。</summary>
        public void ResetToNormal()
        {
            StopSlowMotion();
            Time.timeScale = 1f;
        }

        private IEnumerator SlowMotionRoutine(float scale, float duration)
        {
            Time.timeScale = scale;
            yield return new WaitForSecondsRealtime(duration);
            Time.timeScale = 1f;
            _slowMotionRoutine = null;
        }

        private void StopSlowMotion()
        {
            if (_slowMotionRoutine == null) return;
            StopCoroutine(_slowMotionRoutine);
            _slowMotionRoutine = null;
        }

        private void OnDestroy()
        {
            // timeScale 是全局静态状态，场景重载不会自动重置，必须在这里兜住
            Time.timeScale = 1f;
        }
    }
}
