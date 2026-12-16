using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 直线弹丸：发射瞬间定格方向，飞行中命中敌人结算伤害并回池。
    /// 运动学 Rigidbody + Trigger Collider 保证与敌人碰撞体产生触发事件。
    /// </summary>
    [RequireComponent(typeof(Rigidbody))]
    [DisallowMultipleComponent]
    public class Projectile : MonoBehaviour
    {
        private Vector3 _direction;
        private float _damage;
        private float _speed;
        private float _life;
        private bool _flying;

        private void Awake()
        {
            Rigidbody body = GetComponent<Rigidbody>();
            body.isKinematic = true;
            body.useGravity = false;

            Collider selfCollider = GetComponent<Collider>();
            if (selfCollider != null) selfCollider.isTrigger = true;
        }

        private void OnEnable()
        {
            _flying = false;
        }

        /// <summary>开始飞行。目标在发射瞬间被销毁则直接回池。</summary>
        public void Launch(Transform target, float damage, float speed)
        {
            if (target == null)
            {
                ObjectPool.Instance.Release(gameObject);
                return;
            }

            _direction = (target.position - transform.position).normalized;
            if (_direction.sqrMagnitude <= 0f) _direction = transform.forward;
            _damage = damage;
            _speed = speed;
            _life = GameManager.Balance.projectileLifetime;
            _flying = true;
        }

        private void Update()
        {
            if (!_flying) return;

            transform.position += _direction * (_speed * Time.deltaTime);
            _life -= Time.deltaTime;
            if (_life <= 0f) Release();
        }

        private void OnTriggerEnter(Collider other)
        {
            if (!_flying) return;

            EnemyHealth enemy = other.GetComponentInParent<EnemyHealth>();
            if (enemy == null || enemy.IsDead) return;

            enemy.TakeDamage(_damage);
            Release();
        }

        private void Release()
        {
            _flying = false;
            ObjectPool.Instance.Release(gameObject);
        }
    }
}
