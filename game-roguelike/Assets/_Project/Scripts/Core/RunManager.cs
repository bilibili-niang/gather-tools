using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.SceneManagement;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 单局生命周期与统计：计时、击杀、图腾数、首塔用时，以及死亡状态与场景重开。
    /// 灵晶钱包也由本组件持有（单局资源，随场景重载重置）。
    /// </summary>
    [DisallowMultipleComponent]
    public class RunManager : MonoBehaviour
    {
        public static RunManager Instance { get; private set; }

        [SerializeField] private TimeScaleController timeScale;

        private CrystalWallet _wallet;
        private float _runTime;
        private int _kills;
        private int _totemsPlaced;
        private float _firstTotemTime = -1f;

        public int Kills => _kills;
        public int TotemsPlaced => _totemsPlaced;
        public float RunTime => _runTime;
        /// <summary>进局到第一次放置图腾的秒数，未放置过则为 -1。</summary>
        public float FirstTotemTime => _firstTotemTime;
        public int CrystalCount => _wallet.Current;

        private void Awake()
        {
            if (Instance != null && Instance != this)
            {
                Destroy(gameObject);
                return;
            }

            Instance = this;
        }

        private void OnEnable()
        {
            GameEvents.TotemPlaced += HandleTotemPlaced;
            GameEvents.EnemyKilled += HandleEnemyKilled;
            GameEvents.PlayerDead += HandlePlayerDead;
        }

        private void OnDisable()
        {
            GameEvents.TotemPlaced -= HandleTotemPlaced;
            GameEvents.EnemyKilled -= HandleEnemyKilled;
            GameEvents.PlayerDead -= HandlePlayerDead;
        }

        private void Start()
        {
            GameBalance balance = GameManager.Balance;
            _wallet = new CrystalWallet(balance.crystalStart, balance.crystalMax);
            GameEvents.RaiseCrystalChanged(_wallet.Current);
            GameEvents.RaiseRunStarted();
        }

        private void Update()
        {
            if (GameManager.IsRunning)
            {
                _runTime += Time.deltaTime;
                return;
            }

            // 死亡后暂无结算 UI，先提供 R 键快速重开，保证闭环能反复验证
            if (GameManager.Instance != null &&
                GameManager.Instance.State == GameState.Dead &&
                Keyboard.current != null &&
                Keyboard.current.rKey.wasPressedThisFrame)
            {
                Restart();
            }
        }

        public bool CanAffordCrystals(int amount)
        {
            return _wallet.CanAfford(amount);
        }

        /// <summary>扣灵晶并广播余额变化；余额不足返回 false。</summary>
        public bool TrySpendCrystals(int amount)
        {
            if (!_wallet.TrySpend(amount)) return false;
            GameEvents.RaiseCrystalChanged(_wallet.Current);
            return true;
        }

        /// <summary>增加灵晶（击杀掉落拾取）并广播余额变化。</summary>
        public void AddCrystals(int amount)
        {
            _wallet.Add(amount);
            GameEvents.RaiseCrystalChanged(_wallet.Current);
        }

        /// <summary>单场景重载即重开：状态残留随场景销毁清零。</summary>
        public void Restart()
        {
            if (timeScale != null) timeScale.ResetToNormal();
            SceneManager.LoadScene(SceneManager.GetActiveScene().buildIndex);
        }

        private void HandleTotemPlaced(TotemBase totem)
        {
            _totemsPlaced++;
            if (_firstTotemTime < 0f) _firstTotemTime = _runTime;
        }

        private void HandleEnemyKilled(EnemyHealth enemy)
        {
            _kills++;
        }

        private void HandlePlayerDead()
        {
            GameManager.Instance.SetState(GameState.Dead);
            GameBalance balance = GameManager.Balance;
            if (timeScale != null)
            {
                timeScale.SlowMotion(balance.deathSlowMotionScale, balance.deathSlowMotionDuration);
            }
        }

        private void OnDestroy()
        {
            if (Instance == this) Instance = null;
        }
    }
}
