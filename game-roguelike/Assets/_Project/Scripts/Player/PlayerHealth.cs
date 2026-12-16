using System.Collections.Generic;
using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 玩家血量、同源免伤窗与死亡广播。
    /// 冲刺无敌由 PlayerController 通过 <see cref="SetInvincible"/> 开关。
    /// </summary>
    [DisallowMultipleComponent]
    public class PlayerHealth : MonoBehaviour
    {
        private readonly Dictionary<string, float> _nextHitTimes = new();

        private float _hp;
        private bool _dead;
        private bool _invincible;

        public float CurrentHP => _hp;
        public float MaxHP { get; private set; }
        public bool IsDead => _dead;
        public bool IsInvincible => _invincible;

        private void Start()
        {
            MaxHP = GameManager.Balance.playerMaxHP;
            _hp = MaxHP;
            GameEvents.RaisePlayerDamaged(_hp);
        }

        public void SetInvincible(bool value)
        {
            _invincible = value;
        }

        /// <summary>
        /// 受伤入口。冲刺无敌优先；同一来源在 sameSourceInvulnTime 内不重复结算。
        /// </summary>
        public void TakeDamage(float amount, string sourceId)
        {
            if (_dead || _invincible || amount <= 0f) return;

            float now = Time.time;
            if (_nextHitTimes.TryGetValue(sourceId, out float nextAllowed) && now < nextAllowed) return;
            _nextHitTimes[sourceId] = now + GameManager.Balance.sameSourceInvulnTime;

            _hp = Mathf.Max(0f, _hp - amount);
            GameEvents.RaisePlayerDamaged(_hp);

            if (_hp <= 0f) Die();
        }

        private void Die()
        {
            if (_dead) return;
            _dead = true;
            _invincible = false;
            GameEvents.RaisePlayerDead();
        }
    }
}
