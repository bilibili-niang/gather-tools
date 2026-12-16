using UnityEngine;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 玩家移动与冲刺。阶段1 场地无障碍物，直接用 Transform 位移并钳制在场地边界内。
    /// 冲刺持续时间复用 dodgeInvincibleTime（0.2s），速度 = dodgeDistance / 该时长，保证距离精确 3m。
    /// </summary>
    [RequireComponent(typeof(PlayerInput))]
    [RequireComponent(typeof(PlayerHealth))]
    public class PlayerController : MonoBehaviour
    {
        public static PlayerController Instance { get; private set; }

        private PlayerInput _input;
        private PlayerHealth _health;

        private bool _dashing;
        private float _dashTimer;
        private float _dashCooldownTimer;
        private Vector3 _dashDirection;

        public PlayerHealth Health => _health;
        public bool IsDead => _health.IsDead;

        private void Awake()
        {
            Instance = this;
            _input = GetComponent<PlayerInput>();
            _health = GetComponent<PlayerHealth>();
        }

        private void OnDestroy()
        {
            if (Instance == this) Instance = null;
        }

        private void Update()
        {
            if (!GameManager.IsRunning || _health.IsDead) return;

            GameBalance balance = GameManager.Balance;
            Vector2 move = _input.Move;
            if (move.magnitude < balance.moveDeadzone) move = Vector2.zero;

            _dashCooldownTimer = Mathf.Max(0f, _dashCooldownTimer - Time.deltaTime);

            if (_dashing)
            {
                UpdateDash(balance);
            }
            else
            {
                UpdateMove(move, balance);

                if (_input.DodgePressed && _dashCooldownTimer <= 0f)
                {
                    BeginDash(new Vector3(move.x, 0f, move.y));
                }
            }

            ClampToArena(balance.arenaHalfSize);
        }

        private void UpdateMove(Vector2 move, GameBalance balance)
        {
            Vector3 direction = new Vector3(move.x, 0f, move.y);
            if (direction.sqrMagnitude <= 0f) return;

            direction.Normalize();
            transform.position += direction * (balance.playerMoveSpeed * Time.deltaTime);
            transform.rotation = Quaternion.LookRotation(direction);
        }

        private void BeginDash(Vector3 direction)
        {
            if (direction.sqrMagnitude <= 0f) direction = transform.forward;
            _dashDirection = direction.normalized;
            _dashing = true;
            _dashTimer = GameManager.Balance.dodgeInvincibleTime;
            _dashCooldownTimer = GameManager.Balance.dodgeCooldown;
            _health.SetInvincible(true);
        }

        private void UpdateDash(GameBalance balance)
        {
            float dashSpeed = balance.dodgeDistance / balance.dodgeInvincibleTime;
            transform.position += _dashDirection * (dashSpeed * Time.deltaTime);

            _dashTimer -= Time.deltaTime;
            if (_dashTimer <= 0f)
            {
                _dashing = false;
                _health.SetInvincible(false);
            }
        }

        private void ClampToArena(float halfSize)
        {
            Vector3 position = transform.position;
            position.x = Mathf.Clamp(position.x, -halfSize, halfSize);
            position.z = Mathf.Clamp(position.z, -halfSize, halfSize);
            position.y = 0f;
            transform.position = position;
        }
    }
}
