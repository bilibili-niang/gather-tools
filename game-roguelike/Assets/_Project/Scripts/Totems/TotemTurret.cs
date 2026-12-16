using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 箭塔图腾：按固定间隔索敌射界内最近的敌人，从炮口发射直线弹丸。
    /// 伤害/射速均从 GameBalance 读取，为后续升级乘算表留出接入点。
    /// </summary>
    [RequireComponent(typeof(TotemBase))]
    [DisallowMultipleComponent]
    public class TotemTurret : MonoBehaviour
    {
        [SerializeField] private GameObject projectilePrefab;
        [SerializeField] private Transform muzzle;

        private TotemBase _totem;
        private float _fireTimer;

        private void Awake()
        {
            _totem = GetComponent<TotemBase>();
            if (projectilePrefab == null) GameLog.Error("TotemTurret", "未指定弹丸 Prefab");
        }

        private void Update()
        {
            if (!GameManager.IsRunning || _totem.IsDestroyed) return;

            GameBalance balance = GameManager.Balance;
            _fireTimer -= Time.deltaTime;
            if (_fireTimer > 0f) return;

            EnemyHealth target = _totem.GetClosestTarget();
            if (target == null) return;

            Fire(target, balance);
            _fireTimer = balance.totemFireInterval;
        }

        private void Fire(EnemyHealth target, GameBalance balance)
        {
            if (projectilePrefab == null) return;

            Vector3 origin = muzzle != null ? muzzle.position : transform.position;
            Vector3 direction = target.transform.position - origin;
            if (direction.sqrMagnitude <= 0f) direction = transform.forward;

            GameObject instance = ObjectPool.Instance.Get(projectilePrefab, origin, Quaternion.LookRotation(direction));
            Projectile projectile = instance.GetComponent<Projectile>();
            projectile.Launch(target.transform, balance.totemBaseDamage, balance.projectileSpeed);
        }
    }
}
