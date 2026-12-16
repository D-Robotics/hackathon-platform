"""Run in an isolated network namespace against an installed SDK and a test-only vcan link."""
import argparse
import json
from pathlib import Path
import socket
import struct
import subprocess
import sys
import time

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("installer", type=Path)
parser.add_argument("interface")
args = parser.parse_args()
link_info = json.loads(subprocess.check_output(["ip", "-details", "-json", "link", "show", "dev", args.interface]))[0]
if link_info.get("linkinfo", {}).get("info_kind") != "vcan":
    sys.exit("This fixture may only transmit on a virtual CAN interface")
command = [sys.executable, str(args.installer.resolve()), "--verify-can", args.interface]
tx_count = Path("/sys/class/net") / args.interface / "statistics/tx_packets"


def check(frames, expected_error=None):
    before = int(tx_count.read_text())
    sent = 0
    with socket.socket(socket.PF_CAN, socket.SOCK_RAW, socket.CAN_RAW) as sender:
        sender.bind((args.interface,))
        with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) as probe:
            deadline = time.monotonic() + 8
            while probe.poll() is None and time.monotonic() < deadline:
                for can_id, length in frames:
                    sender.send(struct.pack("=IB3x8s", can_id, length, bytes(8)))
                    sent += 1
                time.sleep(0.05)
            stdout, stderr = probe.communicate(timeout=2)
    assert int(tx_count.read_text()) - before == sent, "The verifier transmitted on the test bus"
    if expected_error:
        assert probe.returncode != 0 and expected_error in stderr, (stdout, stderr)
    else:
        data = json.loads(stdout)
        assert probe.returncode == 0 and data["sdkImport"] and data["can"]["interface"] == args.interface
        assert data["can"]["feedback"] == ["机械臂状态", "关节 1、2 反馈"]


check([], "缺少机械臂状态、关节 1、2 反馈")
check([(0x321, 8), (0x2A1 | socket.CAN_EFF_FLAG, 8), (0x2A5 | socket.CAN_RTR_FLAG, 8), (0x2A5, 7)],
      "缺少机械臂状态、关节 1、2 反馈")
check([(0x2A1, 8)], "缺少关节 1、2 反馈")
check([(0x2A1, 8), (0x2A5, 8)])
print("PASS empty bus, unrelated/extended/remote/short frames, incomplete feedback, complete feedback and zero verifier transmissions")
