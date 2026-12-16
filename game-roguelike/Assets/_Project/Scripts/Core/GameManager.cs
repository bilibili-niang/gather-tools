using System;
using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>全局游戏状态。三选一冻结与死亡结算在后续批次接入。</summary>
    public enum GameState
    {
        Running,
        Paused,
        Choosing,
        Dead
    }

    /// <summary>
    /// 全局状态机 + 数值资产入口。挂在场景内 _Managers 节点，不跨场景常驻。
    /// 数值一律通过 <see cref="Balance"/> 读取，保证单一数据源。
    /// </summary>
    [DisallowMultipleComponent]
    public class GameManager : MonoBehaviour
    {
        public static GameManager Instance { get; private set; }

        [SerializeField] private GameBalance balance;

        public GameState State { get; private set; } = GameState.Running;

        /// <summary>当前单局使用的数值资产，未配置时直接抛错（fail fast，不做兜底）。</summary>
        public static GameBalance Balance
        {
            get
            {
                if (Instance == null || Instance.balance == null)
                {
                    throw new InvalidOperationException(
                        "GameBalance 未配置：请在 _Managers 的 GameManager 组件上指定 Balance_Main 资产");
                }

                return Instance.balance;
            }
        }

        public static bool IsRunning => Instance != null && Instance.State == GameState.Running;

        private void Awake()
        {
            if (Instance != null && Instance != this)
            {
                Destroy(gameObject);
                return;
            }

            Instance = this;
            State = GameState.Running;
        }

        public void SetState(GameState next)
        {
            State = next;
        }

        private void OnDestroy()
        {
            if (Instance == this) Instance = null;
        }
    }
}
