using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 灵晶钱包的纯逻辑实现：不依赖 GameObject / Time，可直接在 EditMode 测试中构造。
    /// 运行时由 RunManager 持有一份，跨局状态随场景重载自然重置。
    /// </summary>
    public class CrystalWallet
    {
        private readonly int _max;
        private int _current;

        public CrystalWallet(int start, int max)
        {
            _max = Mathf.Max(0, max);
            _current = Mathf.Clamp(start, 0, _max);
        }

        public int Current => _current;
        public int Max => _max;

        /// <summary>增加灵晶并钳制到上限，返回增加后的余额。负增量视为无效操作。</summary>
        public int Add(int amount)
        {
            if (amount <= 0) return _current;
            _current = Mathf.Min(_max, _current + amount);
            return _current;
        }

        public bool CanAfford(int cost)
        {
            return cost >= 0 && _current >= cost;
        }

        /// <summary>尝试扣费；余额不足时返回 false 且不改变余额。</summary>
        public bool TrySpend(int cost)
        {
            if (!CanAfford(cost)) return false;
            _current -= cost;
            return true;
        }
    }
}
