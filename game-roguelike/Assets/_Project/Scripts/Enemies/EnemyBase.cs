using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>敌人状态机。阶段1 只做出场 → 追击 → 接触攻击 → 死亡。</summary>
    public enum EnemyState
    {
        Spawning,
        Chasing,
        Attacking,
        Dead
    }

    /// <summary>
    /// 敌人公共状态机骨架。子类只实现追击与攻击行为，状态切换与出场计时由基类负责。
    /// </summary>
    [RequireComponent(typeof(EnemyHealth))]
    public abstract class EnemyBase : MonoBehaviour
    {
        protected EnemyState State { get; private set; } = EnemyState.Spawning;
        protected float StateTimer { get; private set; }
        protected EnemyHealth Health { get; private set; }
        protected PlayerController Player => PlayerController.Instance;

        protected virtual void Awake()
        {
            Health = GetComponent<EnemyHealth>();
        }

        protected virtual void OnEnable()
        {
            EnterState(EnemyState.Spawning);
        }

        protected virtual void Update()
        {
            if (!GameManager.IsRunning || State == EnemyState.Dead) return;

            switch (State)
            {
                case EnemyState.Spawning:
                    StateTimer -= Time.deltaTime;
                    if (StateTimer <= 0f) EnterState(EnemyState.Chasing);
                    break;
                case EnemyState.Chasing:
                    DoChase();
                    break;
                case EnemyState.Attacking:
                    DoAttack();
                    break;
            }
        }

        protected void EnterState(EnemyState next)
        {
            State = next;
            StateTimer = next == EnemyState.Spawning ? GameManager.Balance.enemySpawnRiseTime : 0f;
        }

        /// <summary>追击行为：由子类实现具体移动方式。</summary>
        protected abstract void DoChase();

        /// <summary>接触攻击行为：由子类实现判定与伤害。</summary>
        protected abstract void DoAttack();

        /// <summary>由 EnemyHealth 在死亡时调用，停止后续状态逻辑。</summary>
        public void NotifyDead()
        {
            EnterState(EnemyState.Dead);
        }
    }
}
