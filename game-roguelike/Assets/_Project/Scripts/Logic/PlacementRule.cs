using System.Collections.Generic;
using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 图腾放置合法性的纯逻辑判定：场地边界、与已放置图腾的间距、数量上限。
    /// 不依赖任何组件，TotemPlacer 与 EditMode 测试共用同一份规则。
    /// </summary>
    public static class PlacementRule
    {
        /// <summary>场地边界判定：严格小于半边长，正好贴边视为越界。</summary>
        public static bool IsInsideArena(Vector3 position, float halfSize)
        {
            return Mathf.Abs(position.x) < halfSize && Mathf.Abs(position.z) < halfSize;
        }

        /// <summary>
        /// 间距判定：已有点必须严格大于最小间距。
        /// 例如最小间距 2m 时，距离恰好 2.00m 拒绝、2.01m 通过。
        /// </summary>
        public static bool IsSpacingValid(Vector3 position, IReadOnlyList<Vector3> existingPositions, float minSpacing)
        {
            float minSqr = minSpacing * minSpacing;
            for (int i = 0; i < existingPositions.Count; i++)
            {
                Vector3 delta = existingPositions[i] - position;
                delta.y = 0f;
                if (delta.sqrMagnitude <= minSqr) return false;
            }

            return true;
        }

        /// <summary>完整放置判定：边界 → 数量上限 → 间距。</summary>
        public static bool CanPlace(
            Vector3 position,
            float halfSize,
            float minSpacing,
            int currentCount,
            int maxCount,
            IReadOnlyList<Vector3> existingPositions)
        {
            if (!IsInsideArena(position, halfSize)) return false;
            if (currentCount >= maxCount) return false;
            return IsSpacingValid(position, existingPositions, minSpacing);
        }
    }
}
