using UnityEngine;
using UnityEngine.InputSystem;

namespace Rogue.Gameplay
{
    /// <summary>
    /// Input System 读取封装：移动、冲刺、放置按住/松开、取消、手柄瞄准摇杆。
    /// 动作在代码里构建（不依赖 .inputactions 资产），键鼠与手柄绑定同时启用。
    /// </summary>
    [DisallowMultipleComponent]
    public class PlayerInput : MonoBehaviour
    {
        private InputAction _move;
        private InputAction _dodge;
        private InputAction _place;
        private InputAction _cancel;
        private InputAction _aimStick;

        public Vector2 Move => _move.ReadValue<Vector2>();
        public bool DodgePressed => _dodge.WasPressedThisFrame();
        public bool PlacePressed => _place.WasPressedThisFrame();
        public bool PlaceReleased => _place.WasReleasedThisFrame();
        public bool CancelPressed => _cancel.WasPressedThisFrame();
        public Vector2 AimStick => _aimStick.ReadValue<Vector2>();

        private void Awake()
        {
            _move = new InputAction("Move", InputActionType.Value);
            _move.AddCompositeBinding("2DVector")
                .With("Up", "<Keyboard>/w")
                .With("Down", "<Keyboard>/s")
                .With("Left", "<Keyboard>/a")
                .With("Right", "<Keyboard>/d");
            _move.AddBinding("<Gamepad>/leftStick");

            _dodge = new InputAction("Dodge", InputActionType.Button, "<Keyboard>/space");
            _dodge.AddBinding("<Gamepad>/buttonSouth");

            _place = new InputAction("Place", InputActionType.Button, "<Mouse>/leftButton");
            _place.AddBinding("<Gamepad>/rightTrigger");

            _cancel = new InputAction("Cancel", InputActionType.Button, "<Keyboard>/escape");
            _cancel.AddBinding("<Mouse>/rightButton");
            _cancel.AddBinding("<Gamepad>/buttonEast");

            _aimStick = new InputAction("AimStick", InputActionType.Value, "<Gamepad>/rightStick");
        }

        private void OnEnable()
        {
            _move.Enable();
            _dodge.Enable();
            _place.Enable();
            _cancel.Enable();
            _aimStick.Enable();
        }

        private void OnDisable()
        {
            _move.Disable();
            _dodge.Disable();
            _place.Disable();
            _cancel.Disable();
            _aimStick.Disable();
        }

        private void OnDestroy()
        {
            _move.Dispose();
            _dodge.Dispose();
            _place.Dispose();
            _cancel.Dispose();
            _aimStick.Dispose();
        }
    }
}
