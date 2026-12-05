cmake_minimum_required(VERSION 3.20)
project(GestureSpace3D LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release)
endif()

include(FetchContent)
set(FETCHCONTENT_QUIET OFF)
set(GLFW_BUILD_DOCS OFF CACHE BOOL "" FORCE)
set(GLFW_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(GLFW_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(GLFW_INSTALL OFF CACHE BOOL "" FORCE)
set(JSON_BuildTests OFF CACHE BOOL "" FORCE)
set(JSON_Install OFF CACHE BOOL "" FORCE)

# Pinned versions: the build is reproducible and needs no manual dependency installs.
FetchContent_Declare(glfw  GIT_REPOSITORY https://github.com/glfw/glfw.git            GIT_TAG 3.4    GIT_SHALLOW TRUE)
FetchContent_Declare(glm   GIT_REPOSITORY https://github.com/g-truc/glm.git           GIT_TAG 1.0.1  GIT_SHALLOW TRUE)
FetchContent_Declare(json URL https://github.com/nlohmann/json/releases/download/v3.11.3/json.tar.xz DOWNLOAD_EXTRACT_TIMESTAMP TRUE)
FetchContent_Declare(imgui GIT_REPOSITORY https://github.com/ocornut/imgui.git        GIT_TAG v1.91.5 GIT_SHALLOW TRUE)
FetchContent_MakeAvailable(glfw glm json imgui)

if(MSVC)
  add_compile_options(/W4 /utf-8 /permissive- /wd4100 /wd4505 /wd4244 /wd4267 /wd4127)
  add_compile_definitions(_CRT_SECURE_NO_WARNINGS NOMINMAX _USE_MATH_DEFINES)
else()
  add_compile_options(-Wall -Wextra -Wno-unused-parameter)
endif()

# GL-free logic: protocol, network, scene, interaction, study. Unit-tested without a window.
file(GLOB CORE_SRC CONFIGURE_DEPENDS src/core/*.cpp)
add_library(gs_core STATIC ${CORE_SRC})
target_include_directories(gs_core PUBLIC include)
target_link_libraries(gs_core PUBLIC glm::glm nlohmann_json::nlohmann_json)
if(WIN32)
  target_link_libraries(gs_core PUBLIC ws2_32)
endif()

add_library(glad STATIC third_party/glad/src/glad.c)
target_include_directories(glad PUBLIC third_party/glad/include)

add_library(imgui STATIC
  ${imgui_SOURCE_DIR}/imgui.cpp ${imgui_SOURCE_DIR}/imgui_draw.cpp ${imgui_SOURCE_DIR}/imgui_tables.cpp
  ${imgui_SOURCE_DIR}/imgui_widgets.cpp ${imgui_SOURCE_DIR}/backends/imgui_impl_glfw.cpp
  ${imgui_SOURCE_DIR}/backends/imgui_impl_opengl3.cpp)
target_include_directories(imgui PUBLIC ${imgui_SOURCE_DIR} ${imgui_SOURCE_DIR}/backends)
target_link_libraries(imgui PUBLIC glfw glad)
target_compile_options(imgui PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/w>)

file(GLOB APP_SRC CONFIGURE_DEPENDS src/app/*.cpp)
add_executable(GestureSpace3D ${APP_SRC})
target_link_libraries(GestureSpace3D PRIVATE gs_core imgui glad glfw)
add_custom_command(TARGET GestureSpace3D POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E copy_directory ${CMAKE_SOURCE_DIR}/shaders $<TARGET_FILE_DIR:GestureSpace3D>/shaders)

enable_testing()
add_executable(gs_tests ../tests/cpp/test_core.cpp)
target_link_libraries(gs_tests PRIVATE gs_core)
add_test(NAME core COMMAND gs_tests)
