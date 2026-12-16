using System.Collections.Generic;
using NUnit.Framework;
using Rogue.Gameplay;
using UnityEngine;

namespace Rogue.GameplayTests
{
    /// <summary>放置合法性纯逻辑测试：场地边界、间距边界值、数量上限。</summary>
    public class PlacementRuleTests
    {
        [Test]
        public void IsInsideArena_RejectsBoundaryAndOutside()
        {
            Assert.IsTrue(PlacementRule.IsInsideArena(new Vector3(14f, 0f, -14f), 15f));
            Assert.IsFalse(PlacementRule.IsInsideArena(new Vector3(15f, 0f, 0f), 15f));
            Assert.IsFalse(PlacementRule.IsInsideArena(new Vector3(0f, 0f, -15.5f), 15f));
        }

        [Test]
        public void IsSpacingValid_ExactMinSpacingIsRejected()
        {
            var existing = new List<Vector3> { Vector3.zero };

            Assert.IsFalse(PlacementRule.IsSpacingValid(new Vector3(2f, 0f, 0f), existing, 2f));
        }

        [Test]
        public void IsSpacingValid_AboveMinSpacingIsAccepted()
        {
            var existing = new List<Vector3> { Vector3.zero };

            Assert.IsTrue(PlacementRule.IsSpacingValid(new Vector3(2.01f, 0f, 0f), existing, 2f));
        }

        [Test]
        public void CanPlace_RejectsWhenCountAtMax()
        {
            var existing = new List<Vector3>
            {
                new Vector3(-4f, 0f, 0f),
                new Vector3(0f, 0f, 4f),
                new Vector3(4f, 0f, 0f)
            };

            Assert.IsFalse(PlacementRule.CanPlace(new Vector3(0f, 0f, -4f), 15f, 2f, 3, 3, existing));
        }

        [Test]
        public void CanPlace_AcceptsValidPosition()
        {
            var existing = new List<Vector3> { new Vector3(-4f, 0f, 0f) };

            Assert.IsTrue(PlacementRule.CanPlace(new Vector3(0f, 0f, 0f), 15f, 2f, 1, 3, existing));
        }
    }
}
