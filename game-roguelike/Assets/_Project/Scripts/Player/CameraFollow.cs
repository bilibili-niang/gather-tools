using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>俯视角相机跟随：与帧率无关的指数平滑，跟随玩家并保持固定偏移。</summary>
    public class CameraFollow : MonoBehaviour
    {
        [SerializeField] private Transform target;
        [SerializeField] private Vector3 offset = new Vector3(0f, 12f, -7f);
        [Tooltip("数值越大跟随越紧，10 约为 0.1s 收敛")]
        [SerializeField] private float sharpness = 10f;

        private void Start()
        {
            if (target == null && PlayerController.Instance != null)
            {
                target = PlayerController.Instance.transform;
            }
        }

        private void LateUpdate()
        {
            if (target == null) return;

            Vector3 desired = target.position + offset;
            float t = 1f - Mathf.Exp(-sharpness * Time.deltaTime);
            transform.position = Vector3.Lerp(transform.position, desired, t);
        }
    }
}
