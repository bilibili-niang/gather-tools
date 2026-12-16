using System.Collections.Generic;
using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 图腾公共部分：生命、射界 Trigger 圈（进入/离开维护 HashSet）、被摧毁广播。
    /// 射界依赖运动学 Rigidbody + Trigger SphereCollider 产生碰撞事件。
    /// </summary>
    [RequireComponent(typeof(Rigidbody))]
    [RequireComponent(typeof(SphereCollider))]
    [DisallowMultipleComponent]
    public class TotemBase : MonoBehaviour
    {
        private readonly HashSet<EnemyHealth> _enemiesInRange = new();

        private float _hp;
        private bool _destroyed;

        public bool IsDestroyed => _destroyed;
        public float CurrentHP => _hp;

        private void Awake()
        {
            Rigidbody body = GetComponent<Rigidbody>();
            body.isKinematic = true;
            body.useGravity = false;
        }

        private void Start()
        {
            GameBalance balance = GameManager.Balance;
            _hp = balance.totemMaxHP;

            SphereCollider trigger = GetComponent<SphereCollider>();
            trigger.isTrigger = true;
            trigger.center = Vector3.zero;
            trigger.radius = balance.totemRange;
        }

        private void OnTriggerEnter(Collider other)
        {
            EnemyHealth enemy = other.GetComponentInParent<EnemyHealth>();
            if (enemy != null) _enemiesInRange.Add(enemy);
        }

        private void OnTriggerExit(Collider other)
        {
            EnemyHealth enemy = other.GetComponentInParent<EnemyHealth>();
            if (enemy != null) _enemiesInRange.Remove(enemy);
        }

        /// <summary>射界内最近的存活敌人；没有则返回 null。</summary>
        public EnemyHealth GetClosestTarget()
        {
            // 死亡/回池的敌人可能收不到 Exit，这里按状态清一遍
            _enemiesInRange.RemoveWhere(enemy => enemy == null || enemy.IsDead);

            EnemyHealth closest = null;
            float closestSqr = float.MaxValue;
            foreach (EnemyHealth enemy in _enemiesInRange)
            {
                float sqr = (enemy.transform.position - transform.position).sqrMagnitude;
                if (sqr < closestSqr)
                {
                    closestSqr = sqr;
                    closest = enemy;
                }
            }

            return closest;
        }

        public void TakeDamage(float amount)
        {
            if (_destroyed || amount <= 0f) return;

            _hp = Mathf.Max(0f, _hp - amount);
            if (_hp <= 0f) Die();
        }

        private void Die()
        {
            _destroyed = true;
            GameEvents.RaiseTotemDestroyed(this);
            Destroy(gameObject);
        }
    }
}
