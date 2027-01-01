#!/usr/bin/env bash
# Closes the outbound network for the processes of one Unix group on a CI runner, and adds
# the current user to it. Start a process in the group with `sg <group> -c '...'`. The rule is
# by group, not for the whole runner, because the runner itself must keep reporting to GitHub.
#
# The group may reach the job's own stack and preview server (127.0.0.1 and ::1) and the
# system resolver, and nothing else. Loopback as a whole is not safe to open (MYK9-3897):
# some GitHub runners point api.github.com at a forwarding proxy on 127.0.0.2.
#
# Usage: close-outbound-network.sh <group>
set -euo pipefail

group=${1:?usage: close-outbound-network.sh <group>}

sudo groupadd --force "$group"
sudo usermod -aG "$group" "$(id -un)"

rule() {
  local firewall=$1
  shift
  sudo "$firewall" -A OUTPUT -m owner --gid-owner "$group" "$@"
}

rule iptables -o lo -d 127.0.0.1 -j ACCEPT
# The resolver listens on other loopback addresses, and which one differs between runners.
rule iptables -o lo -p udp --dport 53 -j ACCEPT
rule iptables -o lo -p tcp --dport 53 -j ACCEPT
rule iptables -j REJECT
rule ip6tables -o lo -d ::1 -j ACCEPT
rule ip6tables -j REJECT
