using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 冲脸犬 Rusher：直线追击玩家，接触后持续造成伤害。
    /// 重复伤害由 PlayerHealth 的同源免伤窗节流，不需要额外的攻击冷却。
    /// </summary>
    public class EnemyRusher : EnemyBase
    {
        private string _damageSourceId;

        protected override void Awake()
        {
            base.Awake();
            // 同源免伤标识：同一只敌人的实例 ID 在池化复用期间保持不变
            _damageSourceId = GetInstanceID().ToString();
        }

        protected override void DoChase()
        {
            PlayerController player = Player;
            if (player == null || player.IsDead) return;

            GameBalance balance = GameManager.Balance;
            Vector3 delta = player.transform.position - transform.position;
            delta.y = 0f;

            if (delta.magnitude <= balance.rusherContactRange)
            {
                EnterState(EnemyState.Attacking);
                return;
            }

            Vector3 direction = delta.normalized;
            transform.position += direction * (balance.rusherSpeed * Time.deltaTime);
            transform.rotation = Quaternion.LookRotation(direction);
        }

        protected override void DoAttack()
        {
            PlayerController player = Player;
            if (player == null || player.IsDead) return;

            GameBalance balance = GameManager.Balance;
            Vector3 delta = player.transform.position - transform.position;
            delta.y = 0f;

            if (delta.magnitude > balance.rusherContactRange)
            {
                EnterState(EnemyState.Chasing);
                return;
            }

            player.Health.TakeDamage(balance.rusherDamage, _damageSourceId);
        }
    }
}
