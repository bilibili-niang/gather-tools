using System.Collections.Generic;
using UnityEngine;
using Mouse = UnityEngine.InputSystem.Mouse;

namespace Rogue.Gameplay
{
    /// <summary>
    /// 图腾放置状态机：按住进入预览 → 实时合法性着色 → 松开确认扣费并生成。
    /// 鼠标用屏幕射线打 y=0 地面，手柄用右摇杆方向取玩家前方 3m。
    /// </summary>
    [RequireComponent(typeof(PlayerInput))]
    public class TotemPlacer : MonoBehaviour
    {
        [SerializeField] private Camera aimCamera;
        [SerializeField] private GameObject totemPrefab;
        [SerializeField] private PlacementPreview preview;

        private PlayerInput _input;
        private readonly List<TotemBase> _placedTotems = new();
        private readonly List<Vector3> _placedPositions = new();
        private bool _placing;

        private void Awake()
        {
            _input = GetComponent<PlayerInput>();
            if (aimCamera == null) aimCamera = Camera.main;
            if (totemPrefab == null)
            {
                GameLog.Error("TotemPlacer", "未指定图腾 Prefab");
            }
            else if (totemPrefab.GetComponent<TotemBase>() == null)
            {
                GameLog.Error("TotemPlacer", "图腾 Prefab 上缺少 TotemBase 组件");
            }
        }

        private void OnEnable()
        {
            GameEvents.TotemDestroyed += HandleTotemDestroyed;
        }

        private void OnDisable()
        {
            GameEvents.TotemDestroyed -= HandleTotemDestroyed;
        }

        private void Update()
        {
            if (!GameManager.IsRunning)
            {
                if (_placing) CancelPlacing();
                return;
            }

            if (!_placing && _input.PlacePressed) BeginPlacing();

            if (_placing)
            {
                Vector3 aimPosition = GetAimPosition();
                if (preview != null) preview.Show(aimPosition, CanPlace(aimPosition));
            }

            if (_placing && _input.PlaceReleased) ConfirmOrCancel();
            else if (_placing && _input.CancelPressed) CancelPlacing();
        }

        private void BeginPlacing()
        {
            _placing = true;
        }

        private void ConfirmOrCancel()
        {
            if (totemPrefab == null)
            {
                CancelPlacing();
                return;
            }

            Vector3 position = GetAimPosition();
            if (CanPlace(position) && RunManager.Instance.TrySpendCrystals(GameManager.Balance.totemCost))
            {
                GameObject instance = Instantiate(totemPrefab, position, Quaternion.identity);
                TotemBase totem = instance.GetComponent<TotemBase>();
                _placedTotems.Add(totem);
                _placedPositions.Add(position);
                GameEvents.RaiseTotemPlaced(totem);
            }

            CancelPlacing();
        }

        private void CancelPlacing()
        {
            _placing = false;
            if (preview != null) preview.Hide();
        }

        private Vector3 GetAimPosition()
        {
            GameBalance balance = GameManager.Balance;

            Vector2 stick = _input.AimStick;
            if (stick.magnitude >= balance.aimDeadzone)
            {
                Vector3 direction = new Vector3(stick.x, 0f, stick.y).normalized;
                return transform.position + direction * balance.gamepadAimDistance;
            }

            if (aimCamera != null && Mouse.current != null)
            {
                Ray ray = aimCamera.ScreenPointToRay(Mouse.current.position.ReadValue());
                Plane ground = new Plane(Vector3.up, Vector3.zero);
                if (ground.Raycast(ray, out float distance))
                {
                    Vector3 point = ray.GetPoint(distance);
                    point.y = 0f;
                    return point;
                }
            }

            return transform.position + transform.forward * balance.gamepadAimDistance;
        }

        private bool CanPlace(Vector3 position)
        {
            GameBalance balance = GameManager.Balance;
            if (RunManager.Instance == null || !RunManager.Instance.CanAffordCrystals(balance.totemCost)) return false;

            return PlacementRule.CanPlace(
                position,
                balance.arenaHalfSize,
                balance.minTotemSpacing,
                _placedTotems.Count,
                balance.totemMaxCount,
                _placedPositions);
        }

        private void HandleTotemDestroyed(TotemBase totem)
        {
            int index = _placedTotems.IndexOf(totem);
            if (index < 0) return;

            _placedTotems.RemoveAt(index);
            _placedPositions.RemoveAt(index);
        }
    }
}
