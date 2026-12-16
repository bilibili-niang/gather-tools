using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 敌人血量与死亡结算：受击广播、掉落灵晶、通知状态机并回池。
    /// 阶段1 只有 Rusher，血量直接读 GameBalance.rusherHP；阶段2 拆 EnemyData SO 后按类型配置。
    /// </summary>
    [DisallowMultipleComponent]
    public class EnemyHealth : MonoBehaviour
    {
        [SerializeField] private GameObject crystalPrefab;

        private float _hp;
        private bool _dead;

        public bool IsDead => _dead;
        public float CurrentHP => _hp;

        private void Awake()
        {
            if (crystalPrefab == null) GameLog.Warn("EnemyHealth", "未指定灵晶掉落 Prefab，击杀不会掉灵晶");
        }

        private void OnEnable()
        {
            _dead = false;
            _hp = GameManager.Balance.rusherHP;
        }

        public void TakeDamage(float amount)
        {
            if (_dead || amount <= 0f) return;

            _hp = Mathf.Max(0f, _hp - amount);
            GameEvents.RaiseEnemyHit(amount, transform.position);

            if (_hp <= 0f) Die();
        }

        private void Die()
        {
            _dead = true;
            GameEvents.RaiseEnemyKilled(this);

            if (crystalPrefab != null)
            {
                Vector3 dropPosition = transform.position;
                dropPosition.y = 0f;
                ObjectPool.Instance.Get(crystalPrefab, dropPosition, Quaternion.identity);
            }

            EnemyBase enemyBase = GetComponent<EnemyBase>();
            if (enemyBase != null) enemyBase.NotifyDead();

            ObjectPool.Instance.Release(gameObject);
        }
    }
}
