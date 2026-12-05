#include "gs/net.hpp"

#ifdef _WIN32
#include <winsock2.h>
#include <ws2tcpip.h>
using socklen = int;
static void closeSock(intptr_t s) { closesocket(static_cast<SOCKET>(s)); }
static bool wouldBlock() { return WSAGetLastError() == WSAEWOULDBLOCK; }
static bool startup() {
    static const bool ok = [] { WSADATA d; return WSAStartup(MAKEWORD(2, 2), &d) == 0; }();
    return ok;
}
static bool setNonBlocking(intptr_t s) { u_long on = 1; return ioctlsocket(static_cast<SOCKET>(s), FIONBIO, &on) == 0; }
#else
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <sys/socket.h>
#include <unistd.h>
using socklen = socklen_t;
static void closeSock(intptr_t s) { close(static_cast<int>(s)); }
static bool wouldBlock() { return errno == EWOULDBLOCK || errno == EAGAIN; }
static bool startup() { return true; }
static bool setNonBlocking(intptr_t s) { return fcntl(static_cast<int>(s), F_SETFL, fcntl(static_cast<int>(s), F_GETFL, 0) | O_NONBLOCK) == 0; }
#endif

namespace gs {

static sockaddr_in loopback(uint16_t port) {
    sockaddr_in a{};
    a.sin_family = AF_INET;
    a.sin_port = htons(port);
    a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    return a;
}

UdpReceiver::UdpReceiver(uint16_t port) {
    if (!startup()) { error_ = "network start-up failed"; return; }
    sock_ = static_cast<intptr_t>(::socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP));
    if (sock_ < 0) { error_ = "cannot create socket"; return; }
    sockaddr_in a = loopback(port);
    if (::bind(static_cast<decltype(::socket(0, 0, 0))>(sock_), reinterpret_cast<sockaddr*>(&a), sizeof a) != 0) {
        error_ = "port " + std::to_string(port) + " is already in use (is another copy running?)";
        closeSock(sock_);
        sock_ = -1;
        return;
    }
    socklen len = sizeof a;
    getsockname(static_cast<decltype(::socket(0, 0, 0))>(sock_), reinterpret_cast<sockaddr*>(&a), &len);
    port_ = ntohs(a.sin_port);
    ok_ = setNonBlocking(sock_);
    if (!ok_) error_ = "cannot make socket non-blocking";
}

UdpReceiver::~UdpReceiver() { if (sock_ >= 0) closeSock(sock_); }

std::vector<std::string> UdpReceiver::poll(size_t maxPackets) {
    std::vector<std::string> out;
    if (!ok_) return out;
    char buf[65536];
    while (out.size() < maxPackets) {
        int n = static_cast<int>(::recv(static_cast<decltype(::socket(0, 0, 0))>(sock_), buf, sizeof buf, 0));
        if (n < 0) {
            if (wouldBlock()) break;
            continue;  // e.g. WSAECONNRESET after a peer closed; harmless for UDP
        }
        out.emplace_back(buf, static_cast<size_t>(n));
    }
    return out;
}

UdpSender::UdpSender(uint16_t port) : port_(port) {
    if (startup()) sock_ = static_cast<intptr_t>(::socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP));
}
UdpSender::~UdpSender() { if (sock_ >= 0) closeSock(sock_); }

bool UdpSender::send(const std::string& payload) {
    if (sock_ < 0) return false;
    sockaddr_in a = loopback(port_);
    return ::sendto(static_cast<decltype(::socket(0, 0, 0))>(sock_), payload.data(), static_cast<int>(payload.size()), 0,
                    reinterpret_cast<sockaddr*>(&a), sizeof a) >= 0;
}

}  // namespace gs
