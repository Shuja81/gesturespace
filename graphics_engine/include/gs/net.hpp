#pragma once
// Minimal non-blocking UDP sockets (Winsock on Windows, BSD sockets elsewhere).
#include <cstdint>
#include <string>
#include <vector>

namespace gs {

class UdpReceiver {
public:
    // Binds 127.0.0.1:port only, so nothing outside this computer can send input.
    explicit UdpReceiver(uint16_t port);
    ~UdpReceiver();
    UdpReceiver(const UdpReceiver&) = delete;
    UdpReceiver& operator=(const UdpReceiver&) = delete;

    bool ok() const { return ok_; }
    const std::string& error() const { return error_; }
    uint16_t port() const { return port_; }
    std::vector<std::string> poll(size_t maxPackets = 256);  // everything waiting, oldest first

private:
    intptr_t sock_ = -1;
    uint16_t port_ = 0;
    bool ok_ = false;
    std::string error_;
};

class UdpSender {
public:
    explicit UdpSender(uint16_t port);
    ~UdpSender();
    UdpSender(const UdpSender&) = delete;
    UdpSender& operator=(const UdpSender&) = delete;
    bool send(const std::string& payload);

private:
    intptr_t sock_ = -1;
    uint16_t port_ = 0;
};

}  // namespace gs
