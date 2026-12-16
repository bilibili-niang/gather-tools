using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 放置预览：跟随瞄准点、按合法性切换绿/红材质，并显示图腾射程环。
    /// 视觉子物体由场景/预制体配置；未配置的部分会自动跳过。
    /// </summary>
    public class PlacementPreview : MonoBehaviour
    {
        [SerializeField] private GameObject visualRoot;
        [SerializeField] private Renderer ghostRenderer;
        [SerializeField] private Material validMaterial;
        [SerializeField] private Material invalidMaterial;
        [SerializeField] private LineRenderer rangeRing;
        [SerializeField] private Color validRingColor = new Color(0.2f, 1f, 0.4f, 1f);
        [SerializeField] private Color invalidRingColor = new Color(1f, 0.25f, 0.25f, 1f);
        [SerializeField] private int ringSegments = 48;
        [Tooltip("抬高射程环避免与地面 Z-Fighting")]
        [SerializeField] private float ringGroundOffset = 0.02f;

        public bool IsValid { get; private set; }

        private void Start()
        {
            BuildRangeRing();
            Hide();
        }

        /// <summary>把预览摆到目标位置并按合法性着色。</summary>
        public void Show(Vector3 position, bool valid)
        {
            IsValid = valid;
            transform.position = new Vector3(position.x, 0f, position.z);

            if (visualRoot != null) visualRoot.SetActive(true);
            if (ghostRenderer != null)
            {
                ghostRenderer.enabled = true;
                ghostRenderer.sharedMaterial = valid ? validMaterial : invalidMaterial;
            }

            if (rangeRing != null)
            {
                rangeRing.enabled = true;
                Color color = valid ? validRingColor : invalidRingColor;
                rangeRing.startColor = color;
                rangeRing.endColor = color;
            }
        }

        public void Hide()
        {
            IsValid = false;
            if (visualRoot != null) visualRoot.SetActive(false);
            if (ghostRenderer != null) ghostRenderer.enabled = false;
            if (rangeRing != null) rangeRing.enabled = false;
        }

        private void BuildRangeRing()
        {
            if (rangeRing == null) return;

            float radius = GameManager.Balance.totemRange;
            rangeRing.loop = true;
            rangeRing.useWorldSpace = false;
            rangeRing.positionCount = ringSegments;
            for (int i = 0; i < ringSegments; i++)
            {
                float angle = Mathf.PI * 2f * i / ringSegments;
                rangeRing.SetPosition(i, new Vector3(Mathf.Cos(angle) * radius, ringGroundOffset, Mathf.Sin(angle) * radius));
            }
        }
    }
}
